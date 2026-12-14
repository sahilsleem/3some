import { useCallback, useEffect, useRef, useState } from 'react';
import { ChatRoom } from './components/ChatRoom';
import { LandingCard } from './components/LandingCard';
import {
  type AppPhase,
  type Gender,
  type LobbyServerEvent,
  type Role,
  type RoomServerEvent,
} from './types';

function wsOrigin(): string {
  const raw = import.meta.env.VITE_WS_ORIGIN;
  if (typeof raw === 'string' && raw.trim()) {
    return raw.trim().replace(/\/+$/, '');
  }
  if (window.location.hostname.endsWith('.pages.dev')) {
    return 'wss://3some.isahilsaleem.workers.dev';
  }
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}`;
}

export default function App() {
  const [phase, setPhase] = useState<AppPhase>({ kind: 'landing' });
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [roomNotice, setRoomNotice] = useState<string | null>(null);
  const [inviteCopied, setInviteCopied] = useState(false);
  const [activeUsers, setActiveUsers] = useState<number | null>(null);

  const socketRef = useRef<WebSocket | null>(null);
  const pingIntervalRef = useRef<number | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const lastProfileRef = useRef<{ gender: Gender; age: number; name: string } | null>(null);

  const clearConnections = useCallback(() => {
    if (socketRef.current) {
      try {
        socketRef.current.onclose = null;
        socketRef.current.close();
      } catch {
        // Ignore close failures.
      }
      socketRef.current = null;
    }
    if (pingIntervalRef.current !== null) {
      window.clearInterval(pingIntervalRef.current);
      pingIntervalRef.current = null;
    }
  }, []);

  useEffect(() => clearConnections, [clearConnections]);

  useEffect(() => {
    if (phase.kind !== 'landing') return;
    let disposed = false;
    let pingId: number | null = null;
    const watchWs = new WebSocket(`${wsOrigin()}/ws/lobby?watch=1`);

    watchWs.onopen = () => {
      pingId = window.setInterval(() => {
        if (watchWs.readyState === WebSocket.OPEN) {
          watchWs.send(JSON.stringify({ type: 'ping' }));
        }
      }, 25_000);
    };

    watchWs.onmessage = (event) => {
      if (disposed || typeof event.data !== 'string') return;
      try {
        const payload = JSON.parse(event.data) as LobbyServerEvent;
        if (payload.type === 'active_count' && typeof payload.count === 'number') {
          setActiveUsers(Math.max(1, payload.count));
        }
      } catch {
        // Ignore malformed presence events.
      }
    };

    return () => {
      disposed = true;
      if (pingId !== null) window.clearInterval(pingId);
      try {
        watchWs.onclose = null;
        watchWs.close();
      } catch {
        // Ignore cleanup close failures.
      }
    };
  }, [phase.kind]);

  const connectRoom = useCallback(
    (roomId: string, role: Role, age: number, name: string) => {
      clearConnections();
      setRoomNotice(null);

      setPhase({
        kind: 'room',
        roomId,
        myRole: role,
        myName: name,
        myAge: age,
        status: 'waiting_peers',
        members: { [role]: { name, age } },
        attraction: 0,
        messages: [],
      });

      const ws = new WebSocket(
        `${wsOrigin()}/ws/room/${encodeURIComponent(roomId)}?role=${encodeURIComponent(role)}&age=${age}&name=${encodeURIComponent(name)}`,
      );
      socketRef.current = ws;

      pingIntervalRef.current = window.setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'ping' }));
        }
      }, 20_000);

      ws.onmessage = (event) => {
        if (typeof event.data !== 'string') return;
        let payload: RoomServerEvent;
        try {
          payload = JSON.parse(event.data) as RoomServerEvent;
        } catch {
          return;
        }

        if (payload.type === 'room_state') {
          setPhase((prev) =>
            prev.kind === 'room'
              ? {
                  ...prev,
                  status: payload.status,
                  members: payload.members,
                  attraction: payload.attraction,
                  winner: payload.winner,
                  messages: payload.messages,
                }
              : prev,
          );
          return;
        }

        if (payload.type === 'message') {
          setPhase((prev) =>
            prev.kind === 'room'
              ? {
                  ...prev,
                  attraction: payload.attraction,
                  messages: [...prev.messages, payload.message],
                }
              : prev,
          );
          return;
        }

        if (payload.type === 'status_update') {
          setPhase((prev) =>
            prev.kind === 'room'
              ? {
                  ...prev,
                  status: payload.status,
                  attraction: payload.attraction,
                  winner: payload.winner,
                  endReason: payload.reason,
                }
              : prev,
          );
          return;
        }

        if (payload.type === 'error') {
          setRoomNotice(payload.message);
          window.setTimeout(() => setRoomNotice(null), 2600);
        }
      };

      ws.onclose = () => {
        setPhase((prev) => {
          if (prev.kind !== 'room') return prev;
          if (prev.status === 'decided' || prev.status === 'closed') return prev;
          return {
            ...prev,
            status: 'closed',
            endReason: 'Connection closed.',
          };
        });
      };
    },
    [clearConnections],
  );

  const handleJoinLive = useCallback(
    (gender: Gender, age: number, name: string) => {
      clearConnections();
      setErrorBanner(null);
      lastProfileRef.current = { gender, age, name };

      setPhase({
        kind: 'lobby',
        gender,
        age,
        name,
        boysCount: gender === 'boy' ? 1 : 0,
        girlsCount: gender === 'girl' ? 1 : 0,
      });

      const ws = new WebSocket(
        `${wsOrigin()}/ws/lobby?gender=${encodeURIComponent(gender)}&age=${age}&name=${encodeURIComponent(name)}`,
      );
      socketRef.current = ws;

      pingIntervalRef.current = window.setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'ping' }));
        }
      }, 20_000);

      ws.onmessage = (event) => {
        if (typeof event.data !== 'string') return;
        let payload: LobbyServerEvent;
        try {
          payload = JSON.parse(event.data) as LobbyServerEvent;
        } catch {
          return;
        }

        if (payload.type === 'waiting') {
          setPhase((prev) =>
            prev.kind === 'lobby'
              ? {
                  ...prev,
                  boysCount: payload.boysCount,
                  girlsCount: payload.girlsCount,
                }
              : prev,
          );
          return;
        }

        if (payload.type === 'matched') {
          connectRoom(payload.roomId, payload.role, age, name);
          return;
        }

        if (payload.type === 'error') {
          setErrorBanner(payload.message);
          clearConnections();
          setPhase({ kind: 'landing' });
        }
      };

      ws.onerror = () => {
        setErrorBanner('Could not reach live lobby. Try again in a moment.');
        clearConnections();
        setPhase({ kind: 'landing' });
      };
    },
    [clearConnections, connectRoom],
  );

  const handleSendMessage = useCallback((text: string, replyToId?: string) => {
    if (socketRef.current?.readyState === WebSocket.OPEN) {
      socketRef.current.send(JSON.stringify({ type: 'send_message', text, replyToId }));
    }
  }, []);

  const handleCopyInvite = useCallback(() => {
    const shareUrl = window.location.origin;
    const markCopied = () => {
      setInviteCopied(true);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setInviteCopied(false);
        copyTimerRef.current = null;
      }, 2000);
    };

    if (navigator.clipboard?.writeText) {
      void navigator.clipboard
        .writeText(shareUrl)
        .then(markCopied)
        .catch(() => {
          // Fallback copy below if clipboard permission fails.
          const helper = document.createElement('textarea');
          helper.value = shareUrl;
          helper.setAttribute('readonly', '');
          helper.style.position = 'fixed';
          helper.style.opacity = '0';
          document.body.appendChild(helper);
          helper.select();
          document.execCommand('copy');
          document.body.removeChild(helper);
          markCopied();
        });
      return;
    }

    const helper = document.createElement('textarea');
    helper.value = shareUrl;
    helper.setAttribute('readonly', '');
    helper.style.position = 'fixed';
    helper.style.opacity = '0';
    document.body.appendChild(helper);
    helper.select();
    document.execCommand('copy');
    document.body.removeChild(helper);
    markCopied();
  }, []);

  const handleLeave = useCallback(() => {
    clearConnections();
    setRoomNotice(null);
    setInviteCopied(false);
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }
    setPhase({ kind: 'landing' });
  }, [clearConnections]);

  const handleRejoin = useCallback(() => {
    const profile = lastProfileRef.current;
    if (!profile) {
      handleLeave();
      return;
    }
    handleJoinLive(profile.gender, profile.age, profile.name);
  }, [handleJoinLive, handleLeave]);

  return (
    <div className="app-stage">
      <div className="phone-shell">
        {phase.kind === 'landing' && (
          <LandingCard
            onJoinLive={handleJoinLive}
            errorBanner={errorBanner}
            activeUsers={activeUsers}
          />
        )}

        {phase.kind === 'lobby' && (
          <div className="lobby-wrap">
            <div className="orbit-dots" aria-hidden="true">
              <span className="orbit-dot" />
              <span className="orbit-dot is-warm" />
              <span className="orbit-dot" />
            </div>
            <h2 className="lobby-title">Finding two others…</h2>
            <p className="lobby-sub">
              Matching you into a room close in age.
            </p>
            <div className="lobby-counts">
              {phase.boysCount} boys · {phase.girlsCount} girls waiting
            </div>
            <div className="lobby-actions">
              <button
                type="button"
                className="lobby-invite-btn"
                onClick={handleCopyInvite}
              >
                {inviteCopied ? 'Link copied' : 'Copy invite link'}
              </button>
              <button type="button" className="cancel-btn" onClick={handleLeave}>
                Cancel
              </button>
            </div>
          </div>
        )}

        {phase.kind === 'room' && (
          <ChatRoom
            myRole={phase.myRole}
            status={phase.status}
            members={phase.members}
            attraction={phase.attraction}
            winner={phase.winner}
            endReason={phase.endReason}
            messages={phase.messages}
            notice={roomNotice}
            onSendMessage={handleSendMessage}
            onLeave={handleLeave}
            onRejoin={handleRejoin}
          />
        )}
      </div>
    </div>
  );
}
