import { useCallback, useEffect, useRef, useState } from 'react';
import { ChatRoom } from './components/ChatRoom';
import { LandingCard } from './components/LandingCard';
import type {
  AppPhase,
  ChatMessage,
  Gender,
  LobbyServerEvent,
  Role,
  RoomServerEvent,
  Theme,
} from './types';
import { createDemoInitialState, pickDemoReaction } from './utils/demoBot';

const THEME_KEY = '3some_theme';

function wsOrigin(): string {
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}`;
}

export default function App() {
  const [theme, setTheme] = useState<Theme>(() => {
    try {
      return localStorage.getItem(THEME_KEY) === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });
  const [phase, setPhase] = useState<AppPhase>({ kind: 'landing' });
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [roomNotice, setRoomNotice] = useState<string | null>(null);

  const socketRef = useRef<WebSocket | null>(null);
  const demoTimersRef = useRef<number[]>([]);
  const lastProfileRef = useRef<{ gender: Gender; age: number } | null>(null);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {
      // Ignore storage errors.
    }
  }, [theme]);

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
    for (const timerId of demoTimersRef.current) {
      window.clearTimeout(timerId);
    }
    demoTimersRef.current = [];
  }, []);

  useEffect(() => clearConnections, [clearConnections]);

  const connectRoom = useCallback(
    (roomId: string, role: Role, age: number) => {
      clearConnections();
      setRoomNotice(null);

      setPhase({
        kind: 'room',
        mode: 'live',
        roomId,
        myRole: role,
        myAge: age,
        status: 'waiting_peers',
        members: { [role]: age },
        scores: { boy1: 0, boy2: 0 },
        endsAt: null,
        messages: [],
      });

      const ws = new WebSocket(
        `${wsOrigin()}/ws/room/${encodeURIComponent(roomId)}?role=${encodeURIComponent(role)}&age=${age}`,
      );
      socketRef.current = ws;

      const tickId = window.setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'tick' }));
        }
      }, 2000);
      demoTimersRef.current.push(tickId);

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
                  scores: payload.scores,
                  endsAt: payload.endsAt,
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
                  scores: payload.scores,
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
                  scores: payload.scores,
                  endsAt: payload.endsAt,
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
            endReason: 'Connection closed. All messages vanished.',
          };
        });
      };
    },
    [clearConnections],
  );

  const handleJoinLive = useCallback(
    (gender: Gender, age: number) => {
      clearConnections();
      setErrorBanner(null);
      lastProfileRef.current = { gender, age };

      setPhase({
        kind: 'lobby',
        gender,
        age,
        boysCount: gender === 'boy' ? 1 : 0,
        girlsCount: gender === 'girl' ? 1 : 0,
      });

      const ws = new WebSocket(
        `${wsOrigin()}/ws/lobby?gender=${encodeURIComponent(gender)}&age=${age}`,
      );
      socketRef.current = ws;

      const pingId = window.setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'ping' }));
        }
      }, 20_000);
      demoTimersRef.current.push(pingId);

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
          connectRoom(payload.roomId, payload.role, age);
          return;
        }

        if (payload.type === 'error') {
          setErrorBanner(payload.message);
          clearConnections();
          setPhase({ kind: 'landing' });
        }
      };

      ws.onerror = () => {
        setErrorBanner('Live lobby requires the Cloudflare Worker backend — try "Try solo demo" locally.');
        clearConnections();
        setPhase({ kind: 'landing' });
      };
    },
    [clearConnections, connectRoom],
  );

  const handleStartDemo = useCallback(
    (gender: Gender, age: number) => {
      clearConnections();
      setErrorBanner(null);
      setRoomNotice(null);
      lastProfileRef.current = { gender, age };

      const init = createDemoInitialState(gender, age);
      setPhase({
        kind: 'room',
        mode: 'demo',
        roomId: 'demo',
        myRole: init.myRole,
        myAge: age,
        status: 'active',
        members: init.members,
        scores: init.scores,
        endsAt: init.endsAt,
        messages: init.messages,
      });

      const endTimer = window.setTimeout(() => {
        setPhase((prev) => {
          if (prev.kind !== 'room' || prev.mode !== 'demo' || prev.status !== 'active') return prev;
          const winner: 'boy1' | 'boy2' = prev.scores.boy1 >= prev.scores.boy2 ? 'boy1' : 'boy2';
          return {
            ...prev,
            status: 'decided',
            winner,
            endsAt: null,
            endReason: 'Demo round finished.',
          };
        });
      }, 90_000);
      demoTimersRef.current.push(endTimer);
    },
    [clearConnections],
  );

  const handleSendMessage = useCallback(
    (text: string, replyToId?: string) => {
      if (phase.kind !== 'room') return;

      if (phase.mode === 'live') {
        if (socketRef.current?.readyState === WebSocket.OPEN) {
          socketRef.current.send(JSON.stringify({ type: 'send_message', text, replyToId }));
        }
        return;
      }

      // Solo demo mode
      const target = replyToId ? phase.messages.find((m) => m.id === replyToId) : undefined;
      const scoredFor =
        phase.myRole === 'girl' && target && (target.senderRole === 'boy1' || target.senderRole === 'boy2')
          ? target.senderRole
          : undefined;

      const userMsg: ChatMessage = {
        id: crypto.randomUUID(),
        senderRole: phase.myRole,
        senderAge: phase.myAge,
        text,
        replyTo:
          target && target.senderRole !== 'system'
            ? {
                id: target.id,
                senderRole: target.senderRole,
                snippet: target.text.length > 72 ? `${target.text.slice(0, 71)}…` : target.text,
              }
            : undefined,
        scoredFor,
        createdAt: Date.now(),
      };

      const nextScores = { ...phase.scores };
      if (scoredFor) nextScores[scoredFor] += 1;

      const updatedMessages = [...phase.messages, userMsg];

      setPhase((prev) =>
        prev.kind === 'room'
          ? {
              ...prev,
              scores: nextScores,
              messages: updatedMessages,
            }
          : prev,
      );

      if (phase.status === 'active' || phase.status === 'sudden_death') {
        const reaction = pickDemoReaction(phase.myRole, userMsg, updatedMessages);
        const replyTimer = window.setTimeout(() => {
          setPhase((prev) => {
            if (prev.kind !== 'room' || prev.mode !== 'demo') return prev;
            if (prev.status === 'closed') return prev;
            const botMsg: ChatMessage = {
              id: crypto.randomUUID(),
              createdAt: Date.now(),
              senderAge:
                reaction.message.senderRole !== 'system'
                  ? prev.members[reaction.message.senderRole]
                  : undefined,
              ...reaction.message,
            };
            const scoresAfterBot = { ...prev.scores };
            if (botMsg.scoredFor) {
              scoresAfterBot[botMsg.scoredFor] += 1;
            }
            return {
              ...prev,
              scores: scoresAfterBot,
              messages: [...prev.messages, botMsg],
            };
          });
        }, reaction.delayMs);
        demoTimersRef.current.push(replyTimer);
      }
    },
    [phase],
  );

  const handleLeave = useCallback(() => {
    clearConnections();
    setRoomNotice(null);
    setPhase({ kind: 'landing' });
  }, [clearConnections]);

  const handleRejoin = useCallback(() => {
    const profile = lastProfileRef.current;
    if (!profile) {
      handleLeave();
      return;
    }
    if (phase.kind === 'room' && phase.mode === 'demo') {
      handleStartDemo(profile.gender, profile.age);
    } else {
      handleJoinLive(profile.gender, profile.age);
    }
  }, [handleJoinLive, handleLeave, handleStartDemo, phase]);

  return (
    <div className="app-stage">
      <div className="phone-shell">
        {phase.kind === 'landing' && (
          <LandingCard
            theme={theme}
            onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
            onJoinLive={handleJoinLive}
            onStartDemo={handleStartDemo}
            errorBanner={errorBanner}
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
              Matching two boys and one girl close in age. You’ll drop straight into the room.
            </p>
            <div className="lobby-counts">
              {phase.boysCount} boys · {phase.girlsCount} girls waiting
            </div>
            <button type="button" className="cancel-btn" onClick={handleLeave}>
              Cancel
            </button>
          </div>
        )}

        {phase.kind === 'room' && (
          <ChatRoom
            mode={phase.mode}
            myRole={phase.myRole}
            status={phase.status}
            members={phase.members}
            scores={phase.scores}
            endsAt={phase.endsAt}
            winner={phase.winner}
            endReason={phase.endReason}
            messages={phase.messages}
            notice={roomNotice}
            theme={theme}
            onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
            onSendMessage={handleSendMessage}
            onLeave={handleLeave}
            onRejoin={handleRejoin}
          />
        )}
      </div>
    </div>
  );
}
