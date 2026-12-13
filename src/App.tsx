import { useCallback, useEffect, useRef, useState } from 'react';
import { ChatRoom } from './components/ChatRoom';
import { LandingCard } from './components/LandingCard';
import {
  MAX_ATTRACTION,
  makeId,
  type AppPhase,
  type ChatMessage,
  type Gender,
  type LobbyServerEvent,
  type Role,
  type RoomServerEvent,
  type RoomStatus,
} from './types';
import {
  clampAttraction,
  createDemoInitialState,
  evaluateDemoUserDelta,
  pickDemoReaction,
} from './utils/demoBot';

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

  const socketRef = useRef<WebSocket | null>(null);
  const demoTimersRef = useRef<number[]>([]);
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
    for (const timerId of demoTimersRef.current) {
      window.clearTimeout(timerId);
    }
    demoTimersRef.current = [];
  }, []);

  useEffect(() => clearConnections, [clearConnections]);

  const connectRoom = useCallback(
    (roomId: string, role: Role, age: number, name: string) => {
      clearConnections();
      setRoomNotice(null);

      setPhase({
        kind: 'room',
        mode: 'live',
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

      const pingId = window.setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'ping' }));
        }
      }, 20_000);
      demoTimersRef.current.push(pingId);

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
        setErrorBanner('Could not reach live lobby — try solo demo.');
        clearConnections();
        setPhase({ kind: 'landing' });
      };
    },
    [clearConnections, connectRoom],
  );

  const handleStartDemo = useCallback(
    (gender: Gender, age: number, name: string) => {
      clearConnections();
      setErrorBanner(null);
      setRoomNotice(null);
      lastProfileRef.current = { gender, age, name };

      const init = createDemoInitialState(gender, age, name);
      setPhase({
        kind: 'room',
        mode: 'demo',
        roomId: 'demo',
        myRole: init.myRole,
        myName: init.myName,
        myAge: age,
        status: 'active',
        members: init.members,
        attraction: init.attraction,
        messages: init.messages,
      });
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

      const target = replyToId ? phase.messages.find((m) => m.id === replyToId) : undefined;
      const userDelta =
        phase.status === 'active'
          ? evaluateDemoUserDelta(phase.myRole, text, replyToId, phase.messages)
          : 0;

      const userMsg: ChatMessage = {
        id: makeId(),
        senderRole: phase.myRole,
        senderName: phase.myName,
        senderAge: phase.myAge,
        text,
        replyTo:
          target && target.senderRole !== 'system'
            ? {
                id: target.id,
                senderRole: target.senderRole,
                senderName: target.senderName ?? phase.members[target.senderRole]?.name ?? 'them',
                snippet: target.text.length > 72 ? `${target.text.slice(0, 71)}…` : target.text,
              }
            : undefined,
        createdAt: Date.now(),
      };

      const nextAttraction = clampAttraction(phase.attraction + userDelta);
      const updatedMessages = [...phase.messages, userMsg];

      let nextStatus: RoomStatus = phase.status;
      let nextWinner = phase.winner;
      if (nextStatus === 'active') {
        if (nextAttraction <= -MAX_ATTRACTION) {
          nextStatus = 'decided';
          nextWinner = 'boy1';
        } else if (nextAttraction >= MAX_ATTRACTION) {
          nextStatus = 'decided';
          nextWinner = 'boy2';
        }
      }

      setPhase((prev) =>
        prev.kind === 'room'
          ? {
              ...prev,
              status: nextStatus,
              winner: nextWinner,
              attraction: nextAttraction,
              messages:
                nextStatus === 'decided' && prev.status === 'active'
                  ? [
                      ...updatedMessages,
                      {
                        id: makeId(),
                        senderRole: 'system',
                        text:
                          nextWinner === 'boy1'
                            ? `${prev.members.boy2?.name ?? 'Kabir'} is out. Just you and ${prev.members.girl?.name ?? 'Mira'}.`
                            : 'You have no game.',
                        createdAt: Date.now(),
                      },
                    ]
                  : updatedMessages,
            }
          : prev,
      );

      if (nextStatus === 'active') {
        const reaction = pickDemoReaction(phase.myRole, phase.members, userMsg, updatedMessages);
        const replyTimer = window.setTimeout(() => {
          setPhase((prev) => {
            if (prev.kind !== 'room' || prev.mode !== 'demo' || prev.status !== 'active') return prev;
            const roleKey = reaction.message.senderRole;
            const botMsg: ChatMessage = {
              id: makeId(),
              createdAt: Date.now(),
              senderAge: roleKey !== 'system' ? prev.members[roleKey]?.age : undefined,
              ...reaction.message,
            };
            const afterAttraction = clampAttraction(prev.attraction + reaction.attractionDelta);
            let finalStatus: RoomStatus = prev.status;
            let finalWinner = prev.winner;
            const msgs = [...prev.messages, botMsg];

            if (afterAttraction <= -MAX_ATTRACTION) {
              finalStatus = 'decided';
              finalWinner = 'boy1';
              msgs.push({
                id: makeId(),
                senderRole: 'system',
                text: `${prev.members.boy2?.name ?? 'Kabir'} is out. Just you and ${prev.members.girl?.name ?? 'Mira'}.`,
                createdAt: Date.now(),
              });
            } else if (afterAttraction >= MAX_ATTRACTION) {
              finalStatus = 'decided';
              finalWinner = 'boy2';
              msgs.push({
                id: makeId(),
                senderRole: 'system',
                text: 'You have no game.',
                createdAt: Date.now(),
              });
            }

            return {
              ...prev,
              status: finalStatus,
              winner: finalWinner,
              attraction: afterAttraction,
              messages: msgs,
            };
          });
        }, reaction.delayMs);
        demoTimersRef.current.push(replyTimer);
      }
    },
    [phase],
  );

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
    if (phase.kind === 'room' && phase.mode === 'demo') {
      handleStartDemo(profile.gender, profile.age, profile.name);
    } else {
      handleJoinLive(profile.gender, profile.age, profile.name);
    }
  }, [handleJoinLive, handleLeave, handleStartDemo, phase]);

  return (
    <div className="app-stage">
      <div className="phone-shell">
        {phase.kind === 'landing' && (
          <LandingCard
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
