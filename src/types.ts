export type Gender = 'boy' | 'girl';
export type Role = 'boy1' | 'boy2' | 'girl';
export type RoomStatus = 'waiting_peers' | 'active' | 'decided' | 'closed';

export const MAX_ATTRACTION = 1;

export interface MemberInfo {
  name: string;
  age: number;
}

export interface RoomMembers {
  boy1?: MemberInfo;
  boy2?: MemberInfo;
  girl?: MemberInfo;
}

export function displayMemberName(
  role: Role | 'system',
  members: RoomMembers,
  fallbackName?: string,
): string {
  if (role === 'system') return 'room';
  return fallbackName ?? members[role]?.name ?? (role === 'girl' ? 'Her' : 'Him');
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

export type AppPhase =
  | { kind: 'landing' }
  | { kind: 'lobby'; gender: Gender; age: number; name: string; boysCount: number; girlsCount: number }
  | {
      kind: 'room';
      roomId: string;
      myRole: Role;
      myName: string;
      myAge: number;
      status: RoomStatus;
      members: RoomMembers;
      /** -5 (fully boy1) .. 0 (center) .. +5 (fully boy2) */
      attraction: number;
      winner?: 'boy1' | 'boy2';
      endReason?: string;
      messages: ChatMessage[];
    };

export type LobbyServerEvent =
  | { type: 'waiting'; boysCount: number; girlsCount: number }
  | { type: 'matched'; roomId: string; role: Role }
  | { type: 'active_count'; count: number }
  | { type: 'pong' }
  | { type: 'error'; message: string };

export type RoomServerEvent =
  | {
      type: 'room_state';
      roomId: string;
      status: RoomStatus;
      members: RoomMembers;
      attraction: number;
      winner?: 'boy1' | 'boy2';
      messages: ChatMessage[];
    }
  | { type: 'message'; message: ChatMessage; attraction: number }
  | {
      type: 'status_update';
      status: RoomStatus;
      attraction: number;
      winner?: 'boy1' | 'boy2';
      reason?: string;
    }
  | { type: 'peer_left'; role: Role }
  | { type: 'pong' }
  | { type: 'error'; message: string };
