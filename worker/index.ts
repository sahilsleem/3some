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
  storage: {
    get<T = unknown>(key: string): Promise<T | undefined>;
    put(key: string, value: unknown): Promise<void>;
    delete(key: string): Promise<boolean>;
    setAlarm(scheduledTime: number | Date): Promise<void>;
    deleteAlarm(): Promise<void>;
  };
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
export type RoomStatus = 'waiting_peers' | 'active' | 'decided' | 'closed';

export interface MemberInfo {
  name: string;
  age: number;
}

export interface ReplyPreview {
  id: string;
  senderRole: Role;
  senderName: string;
  snippet: string;
}

export interface ChatMessage {
  id: string;
  senderRole: Role | 'system';
  senderName?: string;
  senderAge?: number;
  text: string;
  replyTo?: ReplyPreview;
  createdAt: number;
}

type LobbyAttachment =
  | {
      kind?: 'waiter';
      id: string;
      gender: Gender;
      age: number;
      name: string;
      joinedAt: number;
    }
  | {
      kind: 'watch';
      id: string;
    };

interface ActiveRoomRecord {
  count: number;
  ts: number;
}

interface CompactMsgMeta {
  id: string;
  r: Role;
  n: string;
  t: string;
}

interface PersistedRoomMeta {
  roomId: string;
  status: RoomStatus;
  scoreDiff: number;
  startedAt: number | null;
  winner?: 'boy1' | 'boy2';
  lastAttributedBoy: 'boy1' | 'boy2' | null;
  rewardedIds: string[];
  recent: CompactMsgMeta[];
  seq: number;
}

interface RoomAttachment {
  role: Role;
  age: number;
  name: string;
  meta?: PersistedRoomMeta;
}

const ROUND_DURATION_MS = 60_000; // Hidden 1-minute floor before anyone can be smoked
const AGE_WINDOW_YEARS = 5;
const AGE_WIDEN_MS = 6_000;
const MIN_MSG_INTERVAL_MS = 850;
const MAX_MESSAGES_IN_RAM = 140;
const MAX_TEXT_LENGTH = 360;
const ROOM_STALE_MS = 3 * 60 * 60 * 1000;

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

function parseName(raw: string | null, fallback: string): string {
  if (!raw) return fallback;
  const cleaned = raw.replace(/[\r\n\t]/g, ' ').trim().slice(0, 18);
  return cleaned.length > 0 ? cleaned : fallback;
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

function clampScoreDiff(val: number): number {
  return Math.max(-24, Math.min(24, val));
}

/* ------------------ Semantic Reply Attribution & Sentiment Engine ------------------ */

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'are', 'you', 'your', 'with', 'that', 'this', 'from', 'just',
  'have', 'what', 'when', 'where', 'how', 'why', 'not', 'but', 'too', 'very', 'all',
  'its', 'it', 'im', 'i', 'me', 'my', 'u', 'ur', 'to', 'of', 'in', 'on', 'at', 'is',
]);

const SYNONYM_GROUP: Record<string, string> = {
  haha: 'laugh', hahaha: 'laugh', lol: 'laugh', lmao: 'laugh', funny: 'laugh', hilarious: 'laugh',
  tea: 'drink', coffee: 'drink', latte: 'drink', chai: 'drink', beer: 'drink', wine: 'drink',
  pizza: 'food', pasta: 'food', burger: 'food', tacos: 'food', eat: 'food', hungry: 'food', dinner: 'food', lunch: 'food',
  movie: 'watch', film: 'watch', show: 'watch', series: 'watch', netflix: 'watch',
  song: 'music', track: 'music', spotify: 'music', album: 'music', band: 'music',
  work: 'job', office: 'job', coding: 'job', college: 'study', uni: 'study', school: 'study',
  sleep: 'tired', exhausted: 'tired', bed: 'tired', sleepy: 'tired',
  city: 'place', town: 'place', home: 'place', live: 'place', stay: 'place',
};

function tokenizeNormalized(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9']+/)
    .map((w) => w.replace(/^'+|'+$/g, ''))
    .filter((w) => w.length >= 2 && !STOP_WORDS.has(w))
    .map((w) => {
      if (SYNONYM_GROUP[w]) return SYNONYM_GROUP[w];
      if (w.length > 5 && w.endsWith('ing')) return w.slice(0, -3);
      if (w.length > 4 && w.endsWith('ed')) return w.slice(0, -2);
      if (w.length > 4 && w.endsWith('s')) return w.slice(0, -1);
      return w;
    });
}

function extractChoiceOptions(questionText: string): string[] {
  const lower = questionText.toLowerCase();
  const match = lower.match(/\b([a-z0-9]{2,14})\s+or\s+([a-z0-9]{2,14})\b/);
  if (!match) return [];
  return [match[1], match[2]];
}

type QuestionIntent = 'choice' | 'location' | 'age_work' | 'yesno' | 'greeting' | 'open';

function detectBoyIntent(text: string): QuestionIntent | null {
  const lower = text.toLowerCase().trim();
  if (extractChoiceOptions(lower).length === 2) return 'choice';
  if (/\b(where|which city|from\??|live|stay|country|state|location)\b/.test(lower)) return 'location';
  if (/\b(age|how old|what do you do|work|job|study|major|college|uni)\b/.test(lower)) return 'age_work';
  if (
    /^(do u|do you|did u|did you|are u|are you|have u|can u|would u|will u|wanna|ever)\b/.test(lower) ||
    /\b(do you|are you|have you|wanna)\b.*\?$/.test(lower)
  ) {
    return 'yesno';
  }
  if (/^(hi|hey|hii|hello|yo|sup|wyd|hru|gm|gn|morning|evening)\b/.test(lower) && lower.length <= 16) {
    return 'greeting';
  }
  if (text.includes('?') || /\b(what|why|how|tell me|favorite|fav|best|worst|explain)\b/.test(lower)) {
    return 'open';
  }
  return null;
}

function answerMatchesIntent(girlText: string, boyText: string, intent: QuestionIntent | null): number {
  const lower = girlText.toLowerCase().trim();
  if (!intent) return 0;

  if (intent === 'choice') {
    const opts = extractChoiceOptions(boyText);
    const words = new Set(lower.split(/[^a-z0-9]+/));
    if (opts.some((opt) => words.has(opt))) return 4.5;
    if (/\b(both|either|neither|first|second)\b/.test(lower)) return 2.5;
  }

  if (intent === 'location') {
    if (
      /\b(from|in|near|city|town|south|north|east|west|side|home|here|delhi|mumbai|pune|bangalore|nyc|london|la|tx|uk|us|india|dubai)\b/.test(
        lower,
      )
    ) {
      return 3.4;
    }
    if (/\b(wbu|u\?|you\?)\b/.test(lower) && lower.length <= 28) return 1.8;
  }

  if (intent === 'age_work') {
    if (/\b(\d{2}|work|working|study|studying|student|engineer|designer|artist|doctor|lawyer|dev|business|college|uni)\b/.test(lower)) {
      return 3.2;
    }
  }

  if (intent === 'yesno') {
    if (/^(yeah|yea|yes|yep|yup|no|nah|nope|never|always|sometimes|maybe|ofc|definitely|probably|not really|a little)\b/.test(lower)) {
      return 3.0;
    }
  }

  if (intent === 'greeting') {
    if (/^(hi|hey|hii|hello|good|great|nm|chilling|tired|bored|nothing much|just)\b/.test(lower)) {
      return 2.0;
    }
  }

  if (intent === 'open') {
    if (/\b(because|cuz|honestly|probably|actually|fav|favorite|story|happened)\b/.test(lower) || lower.length >= 16) {
      return 2.0;
    }
  }

  return 0;
}

function classifyGirlSentiment(text: string): 'negative' | 'dry' | 'warm' | 'neutral' {
  const lower = text.toLowerCase().trim();

  if (
    /\b(no thanks|boring|cringe|weirdo|creep|shut up|leave me alone|go away|not interested|ew|stop texting)\b/.test(
      lower,
    ) ||
    /^(no|nah|nope|ew|stop)\.?$/.test(lower)
  ) {
    return 'negative';
  }

  if (/^(k|ok|okay|idk|idc|hmm|hm|oh|cool|fine|sure|bye)\.?$/.test(lower)) {
    return 'dry';
  }

  if (
    /\b(haha|hahaha|lol|lmao|cute|funny|sweet|smooth|omg|aww|love|crazy|tell me|wait|seriously|actually)\b/.test(
      lower,
    ) ||
    text.includes('?') ||
    text.includes('!') ||
    lower.length >= 22
  ) {
    return 'warm';
  }

  return 'neutral';
}

function wordPresentAsToken(haystackLower: string, targetLower: string): boolean {
  if (!targetLower || targetLower.length < 2) return false;
  const escaped = targetLower.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`).test(haystackLower);
}

/**
 * Global matchmaking queue in RAM.
 */
export class LobbyDO {
  private readonly ctx: DurableObjectState;
  private activeRooms: Map<string, ActiveRoomRecord> | null = null;
  private lastBroadcastTotal = -1;

  constructor(ctx: DurableObjectState) {
    this.ctx = ctx;
  }

  private async loadActiveRooms(): Promise<Map<string, ActiveRoomRecord>> {
    if (!this.activeRooms) {
      const stored = await this.ctx.storage.get<Record<string, ActiveRoomRecord>>('activeRooms');
      this.activeRooms = new Map(Object.entries(stored ?? {}));
    }
    const cutoff = Date.now() - ROOM_STALE_MS;
    let pruned = false;
    for (const [id, rec] of this.activeRooms.entries()) {
      if (!rec || rec.count <= 0 || rec.ts < cutoff) {
        this.activeRooms.delete(id);
        pruned = true;
      }
    }
    if (pruned) {
      await this.saveActiveRooms();
    }
    return this.activeRooms;
  }

  private async saveActiveRooms(): Promise<void> {
    if (!this.activeRooms || this.activeRooms.size === 0) {
      await this.ctx.storage.delete('activeRooms');
      return;
    }
    await this.ctx.storage.put('activeRooms', Object.fromEntries(this.activeRooms));
  }

  private async getTotalActiveUsers(): Promise<number> {
    const rooms = await this.loadActiveRooms();
    let inRooms = 0;
    for (const rec of rooms.values()) {
      inRooms += rec.count;
    }
    let lobbySockets = 0;
    for (const ws of this.ctx.getWebSockets()) {
      if (ws.deserializeAttachment()) lobbySockets += 1;
    }
    return lobbySockets + inRooms;
  }

  private async broadcastActiveCount(force = false): Promise<void> {
    const count = await this.getTotalActiveUsers();
    if (!force && count === this.lastBroadcastTotal) return;
    this.lastBroadcastTotal = count;
    for (const ws of this.ctx.getWebSockets()) {
      const att = ws.deserializeAttachment() as LobbyAttachment | null;
      if (att?.kind === 'watch') {
        safeSend(ws, { type: 'active_count', count });
      }
    }
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === '/internal/room-count' && request.method === 'POST') {
      try {
        const body = (await request.json()) as { roomId?: unknown; count?: unknown };
        const roomId = typeof body.roomId === 'string' ? body.roomId : '';
        const count = typeof body.count === 'number' ? Math.max(0, Math.min(3, Math.floor(body.count))) : 0;
        if (roomId) {
          const rooms = await this.loadActiveRooms();
          if (count <= 0) {
            rooms.delete(roomId);
          } else {
            rooms.set(roomId, { count, ts: Date.now() });
          }
          await this.saveActiveRooms();
          await this.broadcastActiveCount();
        }
        return new Response(JSON.stringify({ ok: true }), {
          headers: { 'content-type': 'application/json; charset=utf-8' },
        });
      } catch {
        return jsonError(400, 'Invalid room count payload.');
      }
    }

    if (url.pathname === '/internal/stats') {
      const activeUsers = await this.getTotalActiveUsers();
      return new Response(JSON.stringify({ ok: true, activeUsers }), {
        headers: {
          'content-type': 'application/json; charset=utf-8',
          'access-control-allow-origin': '*',
        },
      });
    }

    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return jsonError(426, 'WebSocket upgrade required.');
    }

    if (url.searchParams.get('watch') === '1') {
      const pair = new WebSocketPair();
      const client = pair[0];
      const server = pair[1];
      this.ctx.acceptWebSocket(server);
      server.serializeAttachment({ kind: 'watch', id: crypto.randomUUID() } satisfies LobbyAttachment);
      const count = await this.getTotalActiveUsers();
      safeSend(server, { type: 'active_count', count });
      await this.broadcastActiveCount(true);
      const init: WorkerResponseInit = { status: 101, webSocket: client };
      return new Response(null, init);
    }

    const gender = parseGender(url.searchParams.get('gender'));
    const age = parseAge(url.searchParams.get('age'));
    const name = parseName(url.searchParams.get('name'), gender === 'girl' ? 'her' : 'him');

    if (!gender || age === null) {
      return jsonError(400, 'Valid gender and age (18..99) required.');
    }

    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];

    const attachment: LobbyAttachment = {
      kind: 'waiter',
      id: crypto.randomUUID(),
      gender,
      age,
      name,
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
    const att = ws.deserializeAttachment() as LobbyAttachment | null;
    try {
      ws.close();
    } catch {
      // Already closed.
    }
    if (att?.kind === 'watch') {
      await this.broadcastActiveCount();
      return;
    }
    await this.tryMatchAndBroadcast();
  }

  async webSocketError(ws: WorkerWebSocket): Promise<void> {
    const att = ws.deserializeAttachment() as LobbyAttachment | null;
    try {
      ws.close(1011, 'Socket error');
    } catch {
      // Already closed.
    }
    if (att?.kind === 'watch') {
      await this.broadcastActiveCount();
      return;
    }
    await this.tryMatchAndBroadcast();
  }

  async alarm(): Promise<void> {
    await this.tryMatchAndBroadcast();
  }

  private getQueuedEntries(): Array<{
    ws: WorkerWebSocket;
    data: Extract<LobbyAttachment, { kind?: 'waiter' }>;
  }> {
    const entries: Array<{
      ws: WorkerWebSocket;
      data: Extract<LobbyAttachment, { kind?: 'waiter' }>;
    }> = [];
    for (const ws of this.ctx.getWebSockets()) {
      const data = ws.deserializeAttachment() as LobbyAttachment | null;
      if (data && data.kind !== 'watch' && data.id) {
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

      let chosenBoys: Array<{
        ws: WorkerWebSocket;
        data: Extract<LobbyAttachment, { kind?: 'waiter' }>;
      }> = [];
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
      await this.ctx.storage.setAlarm(now + 1_500);
    } else {
      await this.ctx.storage.deleteAlarm();
    }

    await this.broadcastActiveCount();
  }
}

/**
 * Ephemeral 3-way chat room with a hidden 1-minute backend round floor.
 * Visual pull and green/red colors scale gradually with both reply lead and
 * elapsed time so full closure only happens once the 1-minute mark passes.
 */
export class RoomDO {
  private readonly ctx: DurableObjectState;
  private readonly env: Env;
  private hydrated = false;
  private status: RoomStatus = 'waiting_peers';
  private roomId = '';
  private scoreDiff = 0;
  private startedAt: number | null = null;
  private winner: 'boy1' | 'boy2' | undefined;
  private messages: ChatMessage[] = [];
  private recentMsgs: CompactMsgMeta[] = [];
  private rewardedQuoteIds = new Set<string>();
  private lastAttributedBoy: 'boy1' | 'boy2' | null = null;
  private lastSentAt = new Map<Role, number>();
  private members = new Map<Role, MemberInfo>();
  private seq = 0;
  private lastReportedRoomCount = -1;

  constructor(ctx: DurableObjectState, env: Env) {
    this.ctx = ctx;
    this.env = env;
  }

  private async reportCountToLobby(): Promise<void> {
    if (!this.roomId) return;
    const count = this.members.size;
    if (count === this.lastReportedRoomCount) return;
    this.lastReportedRoomCount = count;
    try {
      const lobbyId = this.env.LOBBY.idFromName('global-lobby');
      await this.env.LOBBY.get(lobbyId).fetch('https://lobby/internal/room-count', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ roomId: this.roomId, count }),
      });
    } catch {
      // Ignore transient telemetry failures.
    }
  }

  async fetch(request: Request): Promise<Response> {
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return jsonError(426, 'WebSocket upgrade required.');
    }

    this.ensureHydratedFromSockets();

    const url = new URL(request.url);
    const segments = url.pathname.split('/').filter(Boolean);
    const roomId = segments[2] ?? '';
    const role = parseRole(url.searchParams.get('role'));
    const age = parseAge(url.searchParams.get('age'));

    if (!roomId || !role || age === null) {
      return jsonError(400, 'Valid roomId, role, and age required.');
    }

    const fallbackName = role === 'girl' ? 'Her' : role === 'boy1' ? 'Sam' : 'Alex';
    const name = parseName(url.searchParams.get('name'), fallbackName);

    this.roomId = this.roomId || roomId;

    if (this.status === 'decided' && this.winner && role !== 'girl' && role !== this.winner) {
      return jsonError(410, 'Round already ended for this seat.');
    }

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

    const isNewSeat = !this.members.has(role);
    this.ctx.acceptWebSocket(server);
    this.members.set(role, { name, age });
    server.serializeAttachment({ role, age, name } satisfies RoomAttachment);

    if (isNewSeat) {
      this.messages.push({
        id: crypto.randomUUID(),
        senderRole: 'system',
        text: `${name} aged ${age} joined the chat`,
        createdAt: Date.now(),
      });
    }

    await this.maybeStartRound();
    this.persistMetaToSockets();

    safeSend(server, {
      type: 'room_state',
      roomId: this.roomId,
      status: this.status,
      members: this.snapshotMembers(),
      attraction: this.computeVisualAttraction(),
      winner: this.winner,
      messages: this.messages,
    });

    this.broadcastMembersOrStatus();
    await this.reportCountToLobby();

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

    if (parsed.type === 'ping' || parsed.type === 'tick') {
      await this.evaluateIfTimerReady();
      safeSend(ws, { type: 'pong' });
      return;
    }

    if (parsed.type !== 'send_message') return;

    await this.ensureHydratedFromSockets();

    if (this.status === 'closed') {
      safeSend(ws, { type: 'error', message: 'This room has closed.' });
      return;
    }

    if (this.status === 'decided' && this.winner && attachment.role !== 'girl' && attachment.role !== this.winner) {
      safeSend(ws, { type: 'error', message: 'You have no game.' });
      return;
    }

    const now = Date.now();
    const prevSent = this.lastSentAt.get(attachment.role) ?? 0;
    if (now - prevSent < MIN_MSG_INTERVAL_MS) {
      safeSend(ws, { type: 'error', message: 'Slow down a second.' });
      return;
    }

    const cleanText = typeof parsed.text === 'string' ? parsed.text.trim() : '';
    if (!cleanText || cleanText.length > MAX_TEXT_LENGTH) {
      safeSend(ws, { type: 'error', message: 'Message must be 1 to 360 characters.' });
      return;
    }

    if (/(https?:\/\/|www\.|t\.me\/|discord\.gg\/)/i.test(cleanText)) {
      safeSend(ws, { type: 'error', message: 'Links are not allowed in chat.' });
      return;
    }

    const replyTo = this.findReplyPreview(parsed.replyToId);

    if (this.status === 'active' && attachment.role === 'girl') {
      this.scoreGirlReply(cleanText, replyTo);
    }

    this.lastSentAt.set(attachment.role, now);

    const msgId = crypto.randomUUID();
    const chatMsg: ChatMessage = {
      id: msgId,
      senderRole: attachment.role,
      senderName: attachment.name,
      senderAge: attachment.age,
      text: cleanText,
      replyTo,
      createdAt: now,
    };

    this.messages.push(chatMsg);
    if (this.messages.length > MAX_MESSAGES_IN_RAM) {
      this.messages.splice(0, this.messages.length - MAX_MESSAGES_IN_RAM);
    }

    this.recentMsgs.push({
      id: msgId,
      r: attachment.role,
      n: attachment.name,
      t: cleanText.length > 72 ? `${cleanText.slice(0, 71)}…` : cleanText,
    });
    if (this.recentMsgs.length > 10) {
      this.recentMsgs.splice(0, this.recentMsgs.length - 10);
    }

    this.persistMetaToSockets();

    this.broadcast({
      type: 'message',
      message: chatMsg,
      attraction: this.computeVisualAttraction(now),
    });

    await this.evaluateIfTimerReady(now);
  }

  async alarm(): Promise<void> {
    await this.ensureHydratedFromSockets();
    await this.evaluateIfTimerReady();
  }

  async webSocketClose(ws: WorkerWebSocket): Promise<void> {
    await this.handleDisconnect(ws);
  }

  async webSocketError(ws: WorkerWebSocket): Promise<void> {
    await this.handleDisconnect(ws);
  }

  /**
   * Computes normalized pull (-1..+1) during the 1-minute round.
   * Immediately responsive on every reply (+-0.34 .. +-0.82) so Mira moves
   * dynamically between both guys, reaching +-1.0 only when 1 minute ends.
   */
  private computeVisualAttraction(now = Date.now()): number {
    if (this.status === 'decided' && this.winner) {
      return this.winner === 'boy1' ? -1 : 1;
    }
    if (this.scoreDiff === 0) return 0;

    const elapsedMs = this.startedAt ? Math.max(0, now - this.startedAt) : 0;
    const timeBonus = Math.min(0.08, (elapsedMs / ROUND_DURATION_MS) * 0.08);
    const absScore = Math.abs(this.scoreDiff);
    const stepBase = Math.min(0.74, 0.34 + (absScore - 1) * 0.14);
    const pull = Math.min(0.82, stepBase + timeBonus);
    return Number((Math.sign(this.scoreDiff) * pull).toFixed(3));
  }

  private async evaluateIfTimerReady(now = Date.now()): Promise<void> {
    if (this.status !== 'active' || !this.startedAt) return;
    if (now < this.startedAt + ROUND_DURATION_MS) return;

    if (this.scoreDiff < 0) {
      await this.finalizeDecision('boy1', 'You have no game.');
    } else if (this.scoreDiff > 0) {
      await this.finalizeDecision('boy2', 'You have no game.');
    }
    // If tied at exactly 60s, stay active silently until the next reply breaks scoreDiff !== 0.
  }

  private async ensureHydratedFromSockets(): Promise<void> {
    let newestMeta: PersistedRoomMeta | undefined;
    for (const sock of this.ctx.getWebSockets()) {
      const att = sock.deserializeAttachment() as RoomAttachment | null;
      if (!att) continue;
      if (!this.members.has(att.role)) {
        this.members.set(att.role, { name: att.name, age: att.age });
      }
      if (att.meta && (!newestMeta || att.meta.seq > newestMeta.seq)) {
        newestMeta = att.meta;
      }
    }

    if (!this.hydrated && newestMeta) {
      this.roomId = newestMeta.roomId || this.roomId;
      this.status = newestMeta.status;
      this.scoreDiff = newestMeta.scoreDiff;
      this.startedAt = newestMeta.startedAt;
      this.winner = newestMeta.winner;
      this.lastAttributedBoy = newestMeta.lastAttributedBoy;
      this.rewardedQuoteIds = new Set(newestMeta.rewardedIds);
      this.recentMsgs = newestMeta.recent;
      this.seq = newestMeta.seq;
    }

    this.hydrated = true;
    await this.maybeStartRound();
  }

  private persistMetaToSockets(): void {
    this.seq += 1;
    const rewardedIds = Array.from(this.rewardedQuoteIds).slice(-10);
    const recent = [...this.recentMsgs];
    const meta: PersistedRoomMeta = {
      roomId: this.roomId,
      status: this.status,
      scoreDiff: this.scoreDiff,
      startedAt: this.startedAt,
      winner: this.winner,
      lastAttributedBoy: this.lastAttributedBoy,
      rewardedIds,
      recent,
      seq: this.seq,
    };

    for (const sock of this.ctx.getWebSockets()) {
      const att = sock.deserializeAttachment() as RoomAttachment | null;
      if (!att) continue;
      const copyMeta: PersistedRoomMeta = {
        ...meta,
        rewardedIds: [...meta.rewardedIds],
        recent: [...meta.recent],
      };
      while (
        JSON.stringify({ role: att.role, age: att.age, name: att.name, meta: copyMeta }).length > 1850
      ) {
        if (copyMeta.recent.length > 2) {
          copyMeta.recent.shift();
        } else if (copyMeta.rewardedIds.length > 1) {
          copyMeta.rewardedIds.shift();
        } else {
          break;
        }
      }
      try {
        sock.serializeAttachment({
          role: att.role,
          age: att.age,
          name: att.name,
          meta: copyMeta,
        } satisfies RoomAttachment);
      } catch {
        // Ignore closing sockets.
      }
    }
  }

  private findReplyPreview(replyToId: unknown): ReplyPreview | undefined {
    if (typeof replyToId !== 'string' || replyToId.length === 0) return undefined;

    const full = this.messages.find((m) => m.id === replyToId && m.senderRole !== 'system');
    if (full && full.senderRole !== 'system') {
      return {
        id: full.id,
        senderRole: full.senderRole,
        senderName: full.senderName ?? this.members.get(full.senderRole)?.name ?? 'them',
        snippet: full.text.length > 76 ? `${full.text.slice(0, 75)}…` : full.text,
      };
    }

    const compact = this.recentMsgs.find((m) => m.id === replyToId);
    if (compact) {
      return {
        id: compact.id,
        senderRole: compact.r,
        senderName: compact.n || this.members.get(compact.r)?.name || 'them',
        snippet: compact.t,
      };
    }

    return undefined;
  }

  private scoreGirlReply(girlText: string, replyTo?: ReplyPreview): void {
    const dir = (boy: 'boy1' | 'boy2') => (boy === 'boy1' ? -1 : 1);
    const sentiment = classifyGirlSentiment(girlText);

    if (replyTo && (replyTo.senderRole === 'boy1' || replyTo.senderRole === 'boy2')) {
      const targetBoy = replyTo.senderRole;
      this.lastAttributedBoy = targetBoy;

      if (sentiment === 'negative') {
        this.scoreDiff = clampScoreDiff(this.scoreDiff - dir(targetBoy));
        return;
      }

      if (!this.rewardedQuoteIds.has(replyTo.id)) {
        this.rewardedQuoteIds.add(replyTo.id);
        const weight = sentiment === 'dry' ? 1 : 2;
        this.scoreDiff = clampScoreDiff(this.scoreDiff + dir(targetBoy) * weight);
      } else if (sentiment === 'warm') {
        this.scoreDiff = clampScoreDiff(this.scoreDiff + dir(targetBoy));
      }
      return;
    }

    const boy1Name = (this.members.get('boy1')?.name ?? '').toLowerCase();
    const boy2Name = (this.members.get('boy2')?.name ?? '').toLowerCase();
    const lowerGirl = girlText.toLowerCase();
    const girlTokens = new Set(tokenizeNormalized(girlText));

    const mentions1 = wordPresentAsToken(lowerGirl, boy1Name);
    const mentions2 = wordPresentAsToken(lowerGirl, boy2Name);

    let score1 = 0;
    let score2 = 0;

    if (mentions1 && !mentions2) score1 += 6;
    if (mentions2 && !mentions1) score2 += 6;

    const boyMessages = this.recentMsgs
      .map((m, idx) => ({ msg: m, distFromEnd: this.recentMsgs.length - 1 - idx }))
      .filter((x) => x.msg.r === 'boy1' || x.msg.r === 'boy2')
      .reverse()
      .slice(0, 6);

    if (boyMessages.length === 0) return;

    for (const { msg, distFromEnd } of boyMessages) {
      const recencyDecay = Math.max(0.35, 1 - distFromEnd * 0.14);
      const intent = detectBoyIntent(msg.t);
      const intentScore = answerMatchesIntent(girlText, msg.t, intent);

      const boyTokens = tokenizeNormalized(msg.t);
      let sharedCount = 0;
      for (const tok of boyTokens) {
        if (girlTokens.has(tok)) sharedCount += 1;
      }

      const isSubstantive = msg.t.includes('?') || msg.t.length >= 12;
      const turnWeight = isSubstantive ? 1.15 : 0.35;
      const total = (intentScore + sharedCount * 2.4 + turnWeight) * recencyDecay;

      if (msg.r === 'boy1') {
        score1 = Math.max(score1, total);
      } else {
        score2 = Math.max(score2, total);
      }
    }

    if (this.lastAttributedBoy === 'boy1') score1 += 0.25;
    if (this.lastAttributedBoy === 'boy2') score2 += 0.25;

    // Never leave Mira stuck silent in the middle: fall back to latest boy speaker on close ties
    const attributedBoy: 'boy1' | 'boy2' =
      Math.abs(score1 - score2) >= 0.15
        ? score1 > score2
          ? 'boy1'
          : 'boy2'
        : boyMessages[0].msg.r === 'boy1'
          ? 'boy1'
          : 'boy2';

    this.lastAttributedBoy = attributedBoy;

    if (sentiment === 'negative') {
      this.scoreDiff = clampScoreDiff(this.scoreDiff - dir(attributedBoy));
      return;
    }

    const confidenceDiff = Math.abs(score1 - score2);
    const weight = sentiment === 'warm' && confidenceDiff >= 2.0 ? 2 : 1;
    this.scoreDiff = clampScoreDiff(this.scoreDiff + dir(attributedBoy) * weight);
  }

  private snapshotMembers(): { boy1?: MemberInfo; boy2?: MemberInfo; girl?: MemberInfo } {
    const out: { boy1?: MemberInfo; boy2?: MemberInfo; girl?: MemberInfo } = {};
    for (const [role, info] of this.members.entries()) {
      out[role] = info;
    }
    return out;
  }

  private async maybeStartRound(): Promise<void> {
    if (
      this.status === 'waiting_peers' &&
      this.members.has('boy1') &&
      this.members.has('boy2') &&
      this.members.has('girl')
    ) {
      this.status = 'active';
      this.startedAt = Date.now();
      await this.ctx.storage.setAlarm(this.startedAt + ROUND_DURATION_MS);
    }
  }

  private broadcastMembersOrStatus(): void {
    this.broadcast({
      type: 'room_state',
      roomId: this.roomId,
      status: this.status,
      members: this.snapshotMembers(),
      attraction: this.computeVisualAttraction(),
      winner: this.winner,
      messages: this.messages,
    });
  }

  private async finalizeDecision(winner: 'boy1' | 'boy2', reason: string): Promise<void> {
    this.status = 'decided';
    this.winner = winner;
    this.scoreDiff = winner === 'boy1' ? -24 : 24;
    await this.ctx.storage.deleteAlarm();

    const loser: 'boy1' | 'boy2' = winner === 'boy1' ? 'boy2' : 'boy1';
    const winnerName = this.members.get(winner)?.name ?? 'Winner';
    const loserName = this.members.get(loser)?.name ?? 'Other';
    this.members.delete(loser);

    const sysMsg: ChatMessage = {
      id: crypto.randomUUID(),
      senderRole: 'system',
      text: `${loserName} got smoked. ${winnerName} stays.`,
      createdAt: Date.now(),
    };
    this.messages.push(sysMsg);
    this.persistMetaToSockets();

    const finalPull = this.computeVisualAttraction();

    for (const ws of this.ctx.getWebSockets()) {
      const att = ws.deserializeAttachment() as RoomAttachment | null;
      if (!att) continue;
      safeSend(ws, {
        type: 'status_update',
        status: 'decided',
        attraction: finalPull,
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
          attraction: finalPull,
        });
      }
    }
  }

  private async handleDisconnect(ws: WorkerWebSocket): Promise<void> {
    await this.ensureHydratedFromSockets();

    const att = ws.deserializeAttachment() as RoomAttachment | null;
    try {
      ws.close();
    } catch {
      // Already closed.
    }

    if (!att) return;

    const stillConnected = this.ctx.getWebSockets().some((sock) => {
      if (sock === ws) return false;
      const other = sock.deserializeAttachment() as RoomAttachment | null;
      return other?.role === att.role;
    });

    if (stillConnected) return;

    this.members.delete(att.role);

    try {
      if (this.status === 'waiting_peers') {
        this.broadcast({ type: 'peer_left', role: att.role });
        return;
      }

      if (att.role === 'girl') {
        this.status = 'closed';
        await this.ctx.storage.deleteAlarm();
        this.persistMetaToSockets();
        this.broadcast({
          type: 'status_update',
          status: 'closed',
          attraction: this.computeVisualAttraction(),
          reason: `${att.name} left the room.`,
        });
        this.wipeRamWhenEmpty();
        return;
      }

      if (this.status === 'active' && (att.role === 'boy1' || att.role === 'boy2')) {
        const remainingWinner: 'boy1' | 'boy2' = att.role === 'boy1' ? 'boy2' : 'boy1';
        this.members.set(att.role, { name: att.name, age: att.age });
        await this.finalizeDecision(remainingWinner, `${att.name} left the room.`);
        return;
      }

      if (this.status === 'decided' && att.role === this.winner) {
        this.status = 'closed';
        await this.ctx.storage.deleteAlarm();
        this.persistMetaToSockets();
        this.broadcast({
          type: 'status_update',
          status: 'closed',
          attraction: this.computeVisualAttraction(),
          reason: `${att.name} left the room.`,
        });
      }

      this.wipeRamWhenEmpty();
    } finally {
      await this.reportCountToLobby();
    }
  }

  private wipeRamWhenEmpty(): void {
    if (this.ctx.getWebSockets().length === 0) {
      this.messages = [];
      this.recentMsgs = [];
      this.rewardedQuoteIds.clear();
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

    if (url.pathname === '/api/stats') {
      const lobbyId = env.LOBBY.idFromName('global-lobby');
      return env.LOBBY.get(lobbyId).fetch(new Request('https://lobby/internal/stats'));
    }

    return env.ASSETS.fetch(request);
  },
};
