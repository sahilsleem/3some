/**
 * Minimal Cloudflare Workers & Durable Objects ambient types so strict TS
 * checks cleanly with zero external runtime dependencies.
 */
interface WorkerWebSocket extends WebSocket {
  serializeAttachment(attachment: unknown): void;
  deserializeAttachment(): unknown;
}

interface WebSocketPairConstructor {
  new (): { 0: WorkerWebSocket; 1: WorkerWebSocket };
}

declare const WebSocketPair: WebSocketPairConstructor;

interface WorkerResponseInit extends ResponseInit {
  webSocket?: WorkerWebSocket;
}

interface DurableObjectId {
  toString(): string;
}

interface DurableObjectStub {
  fetch(input: Request | string, init?: RequestInit): Promise<Response>;
}

interface DurableObjectNamespace {
  idFromName(name: string): DurableObjectId;
  get(id: DurableObjectId): DurableObjectStub;
}

interface DurableObjectState {
  getWebSockets(tag?: string): WorkerWebSocket[];
  acceptWebSocket(ws: WorkerWebSocket, tags?: string[]): void;
  setWebSocketAutoResponse(pair: { request: string; response: string }): void;
  setAlarm(scheduledTime: number | Date): Promise<void>;
  deleteAlarm(): Promise<void>;
}

interface Env {
  LOBBY: DurableObjectNamespace;
  ROOM: DurableObjectNamespace;
  ASSETS: {
    fetch(request: Request): Promise<Response>;
  };
}

export type Gender = 'boy' | 'girl';
export type Role = 'boy1' | 'boy2' | 'girl';
export type RoomStatus = 'waiting_peers' | 'active' | 'sudden_death' | 'decided' | 'closed';

export interface ReplyPreview {
  id: string;
  senderRole: Role;
  snippet: string;
}

export interface ChatMessage {
  id: string;
  senderRole: Role | 'system';
  senderAge?: number;
  text: string;
  replyTo?: ReplyPreview;
  scoredFor?: 'boy1' | 'boy2';
  createdAt: number;
}

interface LobbyAttachment {
  id: string;
  gender: Gender;
  age: number;
  joinedAt: number;
}

interface RoomAttachment {
  role: Role;
  age: number;
}

const ROUND_DURATION_MS = 150_000; // 2m 30s
const AGE_WINDOW_YEARS = 5;
const AGE_WIDEN_MS = 6_000;
const MIN_MSG_INTERVAL_MS = 1_100;
const MAX_MESSAGES_IN_RAM = 140;
const MAX_TEXT_LENGTH = 360;

function jsonError(status: number, message: string): Response {
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });
}

function parseAge(raw: string | null): number | null {
  if (!raw) return null;
  const age = Number.parseInt(raw, 10);
  if (!Number.isFinite(age) || age < 18 || age > 99) return null;
  return age;
}

function parseGender(raw: string | null): Gender | null {
  if (raw === 'boy' || raw === 'girl') return raw;
  return null;
}

function parseRole(raw: string | null): Role | null {
  if (raw === 'boy1' || raw === 'boy2' || raw === 'girl') return raw;
  return null;
}

function safeSend(ws: WorkerWebSocket, payload: unknown): void {
  try {
    ws.send(JSON.stringify(payload));
  } catch {
    // Ignore closed sockets during fan-out.
  }
}

function createRoomId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Global matchmaking queue in RAM. Never writes user profiles or rooms to disk.
 * Pairs 2 boys + 1 girl with a 6s +-5y affinity window before widening globally.
 */
export class LobbyDO {
  private readonly ctx: DurableObjectState;

  constructor(ctx: DurableObjectState) {
    this.ctx = ctx;
  }

  async fetch(request: Request): Promise<Response> {
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return jsonError(426, 'WebSocket upgrade required.');
    }

    const url = new URL(request.url);
    const gender = parseGender(url.searchParams.get('gender'));
    const age = parseAge(url.searchParams.get('age'));
    if (!gender || age === null) {
      return jsonError(400, 'Valid gender (boy|girl) and age (18..99) required.');
    }

    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];

    const attachment: LobbyAttachment = {
      id: crypto.randomUUID(),
      gender,
      age,
      joinedAt: Date.now(),
    };

    this.ctx.acceptWebSocket(server);
    server.serializeAttachment(attachment);

    await this.tryMatchAndBroadcast();

    const init: WorkerResponseInit = { status: 101, webSocket: client };
    return new Response(null, init);
  }

  async webSocketMessage(ws: WorkerWebSocket, message: string | ArrayBuffer): Promise<void> {
    if (typeof message !== 'string') return;
    if (message === 'ping') {
      safeSend(ws, { type: 'pong' });
      return;
    }
    try {
      const parsed = JSON.parse(message) as { type?: string };
      if (parsed.type === 'ping') {
        safeSend(ws, { type: 'pong' });
      }
    } catch {
      // Ignore malformed client heartbeats.
    }
  }

  async webSocketClose(ws: WorkerWebSocket): Promise<void> {
    try {
      ws.close();
    } catch {
      // Already closed.
    }
    await this.tryMatchAndBroadcast();
  }

  async webSocketError(ws: WorkerWebSocket): Promise<void> {
    try {
      ws.close(1011, 'Socket error');
    } catch {
      // Already closed.
    }
    await this.tryMatchAndBroadcast();
  }

  async alarm(): Promise<void> {
    await this.tryMatchAndBroadcast();
  }

  private getQueuedEntries(): Array<{ ws: WorkerWebSocket; data: LobbyAttachment }> {
    const entries: Array<{ ws: WorkerWebSocket; data: LobbyAttachment }> = [];
    for (const ws of this.ctx.getWebSockets()) {
      const data = ws.deserializeAttachment() as LobbyAttachment | null;
      if (data && data.id) {
        entries.push({ ws, data });
      }
    }
    entries.sort((a, b) => a.data.joinedAt - b.data.joinedAt);
    return entries;
  }

  private async tryMatchAndBroadcast(): Promise<void> {
    const entries = this.getQueuedEntries();
    const boys = entries.filter((e) => e.data.gender === 'boy');
    const girls = entries.filter((e) => e.data.gender === 'girl');
    const matchedIds = new Set<string>();
    const now = Date.now();

    for (const girl of girls) {
      if (matchedIds.has(girl.data.id)) continue;
      const availableBoys = boys.filter((b) => !matchedIds.has(b.data.id));
      if (availableBoys.length < 2) break;

      const waitedLongEnough = now - girl.data.joinedAt >= AGE_WIDEN_MS;
      const closeBoys = availableBoys.filter(
        (b) =>
          Math.abs(b.data.age - girl.data.age) <= AGE_WINDOW_YEARS ||
          now - b.data.joinedAt >= AGE_WIDEN_MS,
      );

      let chosenBoys: Array<{ ws: WorkerWebSocket; data: LobbyAttachment }> = [];
      if (closeBoys.length >= 2) {
        chosenBoys = closeBoys.slice(0, 2);
      } else if (waitedLongEnough) {
        chosenBoys = availableBoys.slice(0, 2);
      }

      if (chosenBoys.length === 2) {
        const roomId = createRoomId();
        const [boy1, boy2] = chosenBoys;
        matchedIds.add(girl.data.id);
        matchedIds.add(boy1.data.id);
        matchedIds.add(boy2.data.id);

        safeSend(boy1.ws, { type: 'matched', roomId, role: 'boy1' as Role });
        safeSend(boy2.ws, { type: 'matched', roomId, role: 'boy2' as Role });
        safeSend(girl.ws, { type: 'matched', roomId, role: 'girl' as Role });

        try {
          boy1.ws.close(1000, 'Matched');
        } catch {
          // Ignore close error.
        }
        try {
          boy2.ws.close(1000, 'Matched');
        } catch {
          // Ignore close error.
        }
        try {
          girl.ws.close(1000, 'Matched');
        } catch {
          // Ignore close error.
        }
      }
    }

    const remaining = entries.filter((e) => !matchedIds.has(e.data.id));
    const boysCount = remaining.filter((e) => e.data.gender === 'boy').length;
    const girlsCount = remaining.filter((e) => e.data.gender === 'girl').length;

    for (const entry of remaining) {
      safeSend(entry.ws, {
        type: 'waiting',
        boysCount,
        girlsCount,
      });
    }

    if (boysCount >= 2 && girlsCount >= 1) {
      await this.ctx.setAlarm(now + 1_500);
    } else {
      await this.ctx.deleteAlarm();
    }
  }
}

/**
 * Ephemeral 3-way chat room held strictly in RAM.
 * When all participants leave, the Durable Object is reclaimed and nothing remains.
 */
export class RoomDO {
  private readonly ctx: DurableObjectState;
  private status: RoomStatus = 'waiting_peers';
  private roomId = '';
  private scores: { boy1: number; boy2: number } = { boy1: 0, boy2: 0 };
  private endsAt: number | null = null;
  private winner: 'boy1' | 'boy2' | undefined;
  private messages: ChatMessage[] = [];
  private scoredMessageIds = new Set<string>();
  private lastSentAt = new Map<Role, number>();
  private members = new Map<Role, number>();

  constructor(ctx: DurableObjectState) {
    this.ctx = ctx;
  }

  async fetch(request: Request): Promise<Response> {
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return jsonError(426, 'WebSocket upgrade required.');
    }

    const url = new URL(request.url);
    const segments = url.pathname.split('/').filter(Boolean);
    const roomId = segments[2] ?? '';
    const role = parseRole(url.searchParams.get('role'));
    const age = parseAge(url.searchParams.get('age'));

    if (!roomId || !role || age === null) {
      return jsonError(400, 'Valid roomId, role (boy1|boy2|girl), and age (18..99) required.');
    }

    this.roomId = this.roomId || roomId;

    if (this.status === 'decided' && this.winner && role !== 'girl' && role !== this.winner) {
      return jsonError(410, 'Round already ended for this seat.');
    }

    // Disconnect stale duplicate connection for the same seat if reconnecting cleanly.
    for (const existing of this.ctx.getWebSockets()) {
      const att = existing.deserializeAttachment() as RoomAttachment | null;
      if (att?.role === role) {
        try {
          existing.close(4000, 'Replaced by reconnect');
        } catch {
          // Ignore.
        }
      }
    }

    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];

    const attachment: RoomAttachment = { role, age };
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment(attachment);
    this.members.set(role, age);

    this.maybeStartRound();

    safeSend(server, {
      type: 'room_state',
      roomId: this.roomId,
      status: this.status,
      members: this.snapshotMembers(),
      scores: { ...this.scores },
      endsAt: this.endsAt,
      winner: this.winner,
      messages: this.messages,
    });

    this.broadcastMembersOrStatus();

    const init: WorkerResponseInit = { status: 101, webSocket: client };
    return new Response(null, init);
  }

  async webSocketMessage(ws: WorkerWebSocket, message: string | ArrayBuffer): Promise<void> {
    if (typeof message !== 'string') return;

    const attachment = ws.deserializeAttachment() as RoomAttachment | null;
    if (!attachment) return;

    if (message === 'ping') {
      safeSend(ws, { type: 'pong' });
      return;
    }

    let parsed: { type?: string; text?: unknown; replyToId?: unknown };
    try {
      parsed = JSON.parse(message) as { type?: string; text?: unknown; replyToId?: unknown };
    } catch {
      safeSend(ws, { type: 'error', message: 'Invalid JSON message.' });
      return;
    }

    if (parsed.type === 'ping') {
      safeSend(ws, { type: 'pong' });
      return;
    }

    if (parsed.type === 'tick') {
      await this.evaluateRoundEndIfExpired();
      return;
    }

    if (parsed.type !== 'send_message') return;

    await this.evaluateRoundEndIfExpired();

    if (this.status === 'closed') {
      safeSend(ws, { type: 'error', message: 'This room has closed.' });
      return;
    }

    if (this.status === 'decided' && this.winner && attachment.role !== 'girl' && attachment.role !== this.winner) {
      safeSend(ws, { type: 'error', message: 'You got smoked in this room.' });
      return;
    }

    const now = Date.now();
    const prevSent = this.lastSentAt.get(attachment.role) ?? 0;
    if (now - prevSent < MIN_MSG_INTERVAL_MS) {
      safeSend(ws, { type: 'error', message: 'Easy—slow down a second.' });
      return;
    }

    const cleanText = typeof parsed.text === 'string' ? parsed.text.trim() : '';
    if (!cleanText || cleanText.length > MAX_TEXT_LENGTH) {
      safeSend(ws, { type: 'error', message: 'Message must be between 1 and 360 characters.' });
      return;
    }

    let replyTo: ReplyPreview | undefined;
    let scoredFor: 'boy1' | 'boy2' | undefined;

    if (typeof parsed.replyToId === 'string' && parsed.replyToId.length > 0) {
      const target = this.messages.find((m) => m.id === parsed.replyToId && m.senderRole !== 'system');
      if (target && target.senderRole !== 'system') {
        replyTo = {
          id: target.id,
          senderRole: target.senderRole,
          snippet: target.text.length > 76 ? `${target.text.slice(0, 75)}…` : target.text,
        };

        // Instagram-style reply-back point: when the Girl replies to a Boy's unique message.
        if (
          attachment.role === 'girl' &&
          (this.status === 'active' || this.status === 'sudden_death') &&
          (target.senderRole === 'boy1' || target.senderRole === 'boy2') &&
          !this.scoredMessageIds.has(target.id)
        ) {
          this.scoredMessageIds.add(target.id);
          this.scores[target.senderRole] += 1;
          scoredFor = target.senderRole;
        }
      }
    }

    this.lastSentAt.set(attachment.role, now);

    const chatMsg: ChatMessage = {
      id: crypto.randomUUID(),
      senderRole: attachment.role,
      senderAge: attachment.age,
      text: cleanText,
      replyTo,
      scoredFor,
      createdAt: now,
    };

    this.messages.push(chatMsg);
    if (this.messages.length > MAX_MESSAGES_IN_RAM) {
      this.messages.splice(0, this.messages.length - MAX_MESSAGES_IN_RAM);
    }

    this.broadcast({
      type: 'message',
      message: chatMsg,
      scores: { ...this.scores },
    });

    // If in Sudden Death and the girl just awarded a reply-back point, decide immediately!
    if (this.status === 'sudden_death' && scoredFor) {
      await this.finalizeDecision(scoredFor, 'Sudden death reply decided the round.');
    }
  }

  async webSocketClose(ws: WorkerWebSocket): Promise<void> {
    await this.handleDisconnect(ws);
  }

  async webSocketError(ws: WorkerWebSocket): Promise<void> {
    await this.handleDisconnect(ws);
  }

  async alarm(): Promise<void> {
    await this.evaluateRoundEndIfExpired();
  }

  private snapshotMembers(): { boy1?: number; boy2?: number; girl?: number } {
    const out: { boy1?: number; boy2?: number; girl?: number } = {};
    for (const [role, age] of this.members.entries()) {
      out[role] = age;
    }
    return out;
  }

  private maybeStartRound(): void {
    if (
      this.status === 'waiting_peers' &&
      this.members.has('boy1') &&
      this.members.has('boy2') &&
      this.members.has('girl')
    ) {
      this.status = 'active';
      this.endsAt = Date.now() + ROUND_DURATION_MS;
      void this.ctx.setAlarm(this.endsAt);

      this.messages.push({
        id: crypto.randomUUID(),
        senderRole: 'system',
        text: 'All three joined. Impress her—only replies to your messages count.',
        createdAt: Date.now(),
      });
    }
  }

  private broadcastMembersOrStatus(): void {
    this.broadcast({
      type: 'room_state',
      roomId: this.roomId,
      status: this.status,
      members: this.snapshotMembers(),
      scores: { ...this.scores },
      endsAt: this.endsAt,
      winner: this.winner,
      messages: this.messages,
    });
  }

  private async evaluateRoundEndIfExpired(): Promise<void> {
    if (this.status !== 'active' || !this.endsAt) return;
    if (Date.now() < this.endsAt) return;

    if (this.scores.boy1 > this.scores.boy2) {
      await this.finalizeDecision('boy1', 'Time is up.');
    } else if (this.scores.boy2 > this.scores.boy1) {
      await this.finalizeDecision('boy2', 'Time is up.');
    } else {
      this.status = 'sudden_death';
      this.endsAt = null;
      await this.ctx.deleteAlarm();

      const sysMsg: ChatMessage = {
        id: crypto.randomUUID(),
        senderRole: 'system',
        text: 'Tied score — Sudden death. Her next reply decides who stays.',
        createdAt: Date.now(),
      };
      this.messages.push(sysMsg);

      this.broadcast({
        type: 'message',
        message: sysMsg,
        scores: { ...this.scores },
      });
      this.broadcast({
        type: 'status_update',
        status: 'sudden_death',
        scores: { ...this.scores },
        endsAt: null,
        reason: 'Tied score — her next reply decides.',
      });
    }
  }

  private async finalizeDecision(winner: 'boy1' | 'boy2', reason: string): Promise<void> {
    this.status = 'decided';
    this.winner = winner;
    this.endsAt = null;
    await this.ctx.deleteAlarm();

    const loser: 'boy1' | 'boy2' = winner === 'boy1' ? 'boy2' : 'boy1';
    this.members.delete(loser);

    const sysMsg: ChatMessage = {
      id: crypto.randomUUID(),
      senderRole: 'system',
      text: `${winner === 'boy1' ? 'Boy 1' : 'Boy 2'} kept the room. ${loser === 'boy1' ? 'Boy 1' : 'Boy 2'} got smoked.`,
      createdAt: Date.now(),
    };
    this.messages.push(sysMsg);

    for (const ws of this.ctx.getWebSockets()) {
      const att = ws.deserializeAttachment() as RoomAttachment | null;
      if (!att) continue;
      safeSend(ws, {
        type: 'status_update',
        status: 'decided',
        scores: { ...this.scores },
        endsAt: null,
        winner,
        reason,
      });
      if (att.role === loser) {
        try {
          ws.close(1000, 'Smoked');
        } catch {
          // Ignore close failure.
        }
      } else {
        safeSend(ws, {
          type: 'message',
          message: sysMsg,
          scores: { ...this.scores },
        });
      }
    }
  }

  private async handleDisconnect(ws: WorkerWebSocket): Promise<void> {
    const att = ws.deserializeAttachment() as RoomAttachment | null;
    try {
      ws.close();
    } catch {
      // Already closed.
    }

    if (!att) return;

    // Only treat as seat departure if no replacement socket exists for that role.
    const stillConnected = this.ctx.getWebSockets().some((sock) => {
      if (sock === ws) return false;
      const other = sock.deserializeAttachment() as RoomAttachment | null;
      return other?.role === att.role;
    });

    if (stillConnected) return;

    this.members.delete(att.role);

    if (this.status === 'waiting_peers') {
      this.broadcast({ type: 'peer_left', role: att.role });
      return;
    }

    // If the Girl leaves anytime during active/decided chat, end cleanly and wipe RAM.
    if (att.role === 'girl') {
      this.status = 'closed';
      this.endsAt = null;
      await this.ctx.deleteAlarm();
      this.broadcast({
        type: 'status_update',
        status: 'closed',
        scores: { ...this.scores },
        endsAt: null,
        reason: 'She left the room. Messages deleted.',
      });
      this.wipeRamWhenEmpty();
      return;
    }

    // If a Boy leaves during an active or sudden death round, the remaining Boy wins by default.
    if ((this.status === 'active' || this.status === 'sudden_death') && (att.role === 'boy1' || att.role === 'boy2')) {
      const remainingWinner: 'boy1' | 'boy2' = att.role === 'boy1' ? 'boy2' : 'boy1';
      await this.finalizeDecision(remainingWinner, `${att.role === 'boy1' ? 'Boy 1' : 'Boy 2'} left the room.`);
      return;
    }

    // If the winning Boy leaves the 2-way chat, close the room and wipe RAM.
    if (this.status === 'decided' && att.role === this.winner) {
      this.status = 'closed';
      this.broadcast({
        type: 'status_update',
        status: 'closed',
        scores: { ...this.scores },
        endsAt: null,
        reason: 'Your match left the room. Messages deleted.',
      });
    }

    this.wipeRamWhenEmpty();
  }

  private wipeRamWhenEmpty(): void {
    if (this.ctx.getWebSockets().length === 0) {
      this.messages = [];
      this.scoredMessageIds.clear();
      this.lastSentAt.clear();
      this.members.clear();
    }
  }

  private broadcast(payload: unknown): void {
    for (const ws of this.ctx.getWebSockets()) {
      safeSend(ws, payload);
    }
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === '/ws/lobby') {
      const lobbyId = env.LOBBY.idFromName('global-lobby');
      return env.LOBBY.get(lobbyId).fetch(request);
    }

    if (url.pathname.startsWith('/ws/room/')) {
      const segments = url.pathname.split('/').filter(Boolean);
      const roomId = segments[2];
      if (!roomId) {
        return jsonError(400, 'Room id required.');
      }
      const id = env.ROOM.idFromName(roomId);
      return env.ROOM.get(id).fetch(request);
    }

    if (url.pathname === '/api/health') {
      return new Response(JSON.stringify({ ok: true, service: '3some', storage: 'ram-only' }), {
        headers: { 'content-type': 'application/json; charset=utf-8' },
      });
    }

    return env.ASSETS.fetch(request);
  },
};
