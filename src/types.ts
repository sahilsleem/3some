export type Gender = 'boy' | 'girl';
export type Role = 'boy1' | 'boy2' | 'girl';
export type RoomStatus = 'waiting_peers' | 'active' | 'sudden_death' | 'decided' | 'closed';
export type Theme = 'light' | 'dark';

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

export interface RoomMembers {
  boy1?: number;
  boy2?: number;
  girl?: number;
}

export interface RoomScores {
  boy1: number;
  boy2: number;
}

export type AppPhase =
  | { kind: 'landing' }
  | { kind: 'lobby'; gender: Gender; age: number; boysCount: number; girlsCount: number }
  | {
      kind: 'room';
      mode: 'live' | 'demo';
      roomId: string;
      myRole: Role;
      myAge: number;
      status: RoomStatus;
      members: RoomMembers;
      scores: RoomScores;
      endsAt: number | null;
      winner?: 'boy1' | 'boy2';
      endReason?: string;
      messages: ChatMessage[];
    };

export type LobbyServerEvent =
  | { type: 'waiting'; boysCount: number; girlsCount: number }
  | { type: 'matched'; roomId: string; role: Role }
  | { type: 'pong' }
  | { type: 'error'; message: string };

export type RoomServerEvent =
  | {
      type: 'room_state';
      roomId: string;
      status: RoomStatus;
      members: RoomMembers;
      scores: RoomScores;
      endsAt: number | null;
      winner?: 'boy1' | 'boy2';
      messages: ChatMessage[];
    }
  | { type: 'message'; message: ChatMessage; scores: RoomScores }
  | {
      type: 'status_update';
      status: RoomStatus;
      scores: RoomScores;
      endsAt: number | null;
      winner?: 'boy1' | 'boy2';
      reason?: string;
    }
  | { type: 'peer_left'; role: Role }
  | { type: 'pong' }
  | { type: 'error'; message: string };
