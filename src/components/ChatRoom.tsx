import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { ChatMessage, Role, RoomMembers, RoomScores, RoomStatus, Theme } from '../types';
import { roleLabel } from '../utils/demoBot';

interface ChatRoomProps {
  mode: 'live' | 'demo';
  myRole: Role;
  status: RoomStatus;
  members: RoomMembers;
  scores: RoomScores;
  endsAt: number | null;
  winner?: 'boy1' | 'boy2';
  endReason?: string;
  messages: ChatMessage[];
  notice: string | null;
  theme: Theme;
  onToggleTheme: () => void;
  onSendMessage: (text: string, replyToId?: string) => void;
  onLeave: () => void;
  onRejoin: () => void;
}

function formatClock(msRemaining: number): string {
  const totalSec = Math.max(0, Math.ceil(msRemaining / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

interface SwipeMessageProps {
  msg: ChatMessage;
  myRole: Role;
  isHighlighted: boolean;
  onReply: (msg: ChatMessage) => void;
  onJumpToMessage: (messageId: string) => void;
}

function SwipeMessageRow({
  msg,
  myRole,
  isHighlighted,
  onReply,
  onJumpToMessage,
}: SwipeMessageProps) {
  const [dragX, setDragX] = useState(0);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const triggeredRef = useRef(false);

  if (msg.senderRole === 'system') {
    return <div className="system-line">{msg.text}</div>;
  }

  const isMine = msg.senderRole === myRole;
  const isGirl = msg.senderRole === 'girl';

  const handleTouchStart = (e: React.TouchEvent) => {
    const touch = e.touches[0];
    if (!touch) return;
    touchStartRef.current = { x: touch.clientX, y: touch.clientY };
    triggeredRef.current = false;
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    const start = touchStartRef.current;
    const touch = e.touches[0];
    if (!start || !touch) return;

    const dx = touch.clientX - start.x;
    const dy = Math.abs(touch.clientY - start.y);

    // Cancel swipe if the user is scrolling vertically.
    if (dy > 24 && Math.abs(dx) < dy) {
      touchStartRef.current = null;
      setDragX(0);
      return;
    }

    if (dx > 8) {
      const clamped = Math.min(58, dx * 0.7);
      setDragX(clamped);
      if (clamped >= 44 && !triggeredRef.current) {
        triggeredRef.current = true;
      }
    }
  };

  const handleTouchEnd = () => {
    if (triggeredRef.current) {
      onReply(msg);
    }
    touchStartRef.current = null;
    triggeredRef.current = false;
    setDragX(0);
  };

  return (
    <div id={`msg-${msg.id}`} className={`msg-row ${isMine ? 'is-mine' : ''}`}>
      <div
        className="msg-swipe-track"
        style={{
          transform: dragX > 0 ? `translateX(${dragX}px)` : undefined,
          transition: dragX === 0 ? 'transform 0.24s cubic-bezier(0.22, 1, 0.36, 1)' : 'none',
        }}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchEnd}
      >
        {dragX > 10 && (
          <span
            className="swipe-reply-hint"
            style={{
              opacity: Math.min(1, dragX / 42),
              transform: `scale(${0.75 + Math.min(0.35, dragX / 120)})`,
            }}
            aria-hidden="true"
          >
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
              <path d="M9 14 4 9l5-5" />
              <path d="M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5v0a5.5 5.5 0 0 1-5.5 5.5H11" />
            </svg>
          </span>
        )}

        <div className={`bubble ${isMine ? 'is-mine' : ''} ${isGirl ? 'is-girl' : ''} ${isHighlighted ? 'is-highlighted' : ''}`}>
          <div className="bubble-meta">
            <span className="bubble-sender">
              {roleLabel(msg.senderRole, myRole)}
              {msg.senderAge ? ` · ${msg.senderAge}` : ''}
            </span>
            {msg.scoredFor && (
              <span className="score-badge">
                +1 {msg.scoredFor === myRole ? 'you' : roleLabel(msg.scoredFor, myRole)}
              </span>
            )}
          </div>

          {msg.replyTo && (
            <button
              type="button"
              className="reply-quote"
              onClick={() => onJumpToMessage(msg.replyTo!.id)}
            >
              <span className="reply-quote-author">{roleLabel(msg.replyTo.senderRole, myRole)}</span>
              <span className="reply-quote-text">{msg.replyTo.snippet}</span>
            </button>
          )}

          <p className="bubble-text">{msg.text}</p>
        </div>

        <button
          type="button"
          className="reply-action-btn"
          aria-label={`Reply to ${roleLabel(msg.senderRole, myRole)}`}
          onClick={() => onReply(msg)}
          title="Reply"
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M9 14 4 9l5-5" />
            <path d="M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5v0a5.5 5.5 0 0 1-5.5 5.5H11" />
          </svg>
        </button>
      </div>
    </div>
  );
}

export function ChatRoom({
  mode,
  myRole,
  status,
  members,
  scores,
  endsAt,
  winner,
  endReason,
  messages,
  notice,
  theme,
  onToggleTheme,
  onSendMessage,
  onLeave,
  onRejoin,
}: ChatRoomProps) {
  const [draft, setDraft] = useState('');
  const [replyingTo, setReplyingTo] = useState<ChatMessage | null>(null);
  const [highlightedId, setHighlightedId] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 500);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages.length]);

  const timeLabel = useMemo(() => {
    if (status === 'waiting_peers') return 'joining…';
    if (status === 'sudden_death') return 'Sudden death';
    if (status === 'decided') return '2-way chat';
    if (status === 'closed') return 'ended';
    if (!endsAt) return '02:30';
    return formatClock(endsAt - nowMs);
  }, [endsAt, nowMs, status]);

  const isSmoked = status === 'decided' && winner && myRole !== 'girl' && myRole !== winner;
  const isClosed = status === 'closed';
  const composerDisabled = Boolean(isSmoked || isClosed);

  const handleSelectReply = (msg: ChatMessage) => {
    if (msg.senderRole === 'system') return;
    setReplyingTo(msg);
    inputRef.current?.focus();
  };

  const handleJump = (messageId: string) => {
    const target = document.getElementById(`msg-${messageId}`);
    if (!target) return;
    target.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setHighlightedId(messageId);
    window.setTimeout(() => setHighlightedId(null), 900);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = draft.trim();
    if (!clean || composerDisabled) return;
    onSendMessage(clean, replyingTo?.id);
    setDraft('');
    setReplyingTo(null);
  };

  const boy1Lead = scores.boy1 > scores.boy2 || winner === 'boy1';
  const boy2Lead = scores.boy2 > scores.boy1 || winner === 'boy2';

  return (
    <>
      <header className="chat-header">
        <div className="chat-header-top">
          <button type="button" className="wordmark" onClick={onLeave} title="Leave room">
            <span className="wordmark-text">
              <span className="wordmark-num">3</span>some
            </span>
          </button>

          <span className={`timer-pill ${status === 'sudden_death' ? 'is-hot' : ''}`}>
            {mode === 'demo' ? `demo · ${timeLabel}` : timeLabel}
          </span>

          <div className="header-actions">
            <button
              type="button"
              className="icon-btn"
              onClick={onToggleTheme}
              aria-label="Toggle theme"
            >
              {theme === 'dark' ? (
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                  <circle cx="12" cy="12" r="4" />
                  <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2" />
                </svg>
              ) : (
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                  <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
                </svg>
              )}
            </button>

            <button
              type="button"
              className="icon-btn"
              onClick={onLeave}
              aria-label="Leave chat"
              title="Leave chat"
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                <path d="M18 6 6 18M6 6l12 12" />
              </svg>
            </button>
          </div>
        </div>

        <div className="scoreboard" aria-label="Reply score">
          <div className={`score-seat ${boy1Lead ? 'is-leading' : ''}`}>
            <span className="score-seat-name">
              {myRole === 'boy1' ? 'You' : 'Boy 1'}
              {members.boy1 ? ` · ${members.boy1}` : ''}
            </span>
            <span className="score-seat-val">{scores.boy1}</span>
          </div>

          <span className="girl-chip">
            {myRole === 'girl' ? 'you decide' : `Girl${members.girl ? ` · ${members.girl}` : ''}`}
          </span>

          <div className={`score-seat ${boy2Lead ? 'is-leading' : ''}`}>
            <span className="score-seat-name">
              {myRole === 'boy2' ? 'You' : 'Boy 2'}
              {members.boy2 ? ` · ${members.boy2}` : ''}
            </span>
            <span className="score-seat-val">{scores.boy2}</span>
          </div>
        </div>
      </header>

      <div ref={scrollRef} className="chat-scroll">
        {messages.map((msg) => (
          <SwipeMessageRow
            key={msg.id}
            msg={msg}
            myRole={myRole}
            isHighlighted={highlightedId === msg.id}
            onReply={handleSelectReply}
            onJumpToMessage={handleJump}
          />
        ))}
      </div>

      <div className="composer-wrap">
        {notice && <div className="inline-banner">{notice}</div>}

        {replyingTo && replyingTo.senderRole !== 'system' && (
          <div className="reply-banner">
            <div className="reply-banner-copy">
              <span className="reply-banner-title">
                Replying to {roleLabel(replyingTo.senderRole, myRole)}
              </span>
              <span className="reply-banner-snippet">{replyingTo.text}</span>
            </div>
            <button
              type="button"
              className="icon-btn"
              onClick={() => setReplyingTo(null)}
              aria-label="Cancel reply"
            >
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M18 6 6 18M6 6l12 12" />
              </svg>
            </button>
          </div>
        )}

        <form className="composer-form" onSubmit={handleSubmit}>
          <input
            ref={inputRef}
            type="text"
            className="composer-input"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={
              myRole === 'girl'
                ? 'Swipe right on a message to reply & score…'
                : 'Write something worth a reply…'
            }
            maxLength={360}
            disabled={composerDisabled}
          />
          <button
            type="submit"
            className="send-btn"
            aria-label="Send message"
            disabled={composerDisabled || draft.trim().length === 0}
          >
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
              <path d="M12 19V5M5 12l7-7 7 7" />
            </svg>
          </button>
        </form>
      </div>

      {(isSmoked || isClosed) && (
        <div className="end-overlay" role="dialog" aria-modal="true">
          <div className="end-card">
            <span className="end-kicker">
              {isSmoked ? 'Round ended' : 'Room wiped'}
            </span>
            <h2 className="end-title">
              {isSmoked ? 'You got smoked.' : 'Nothing left here.'}
            </h2>
            <p className="end-copy">
              {isSmoked
                ? `She replied more to the other guy (${scores.boy1} – ${scores.boy2}). All messages vanish the moment you go.`
                : endReason ?? 'Someone left the room. Every message has been permanently deleted.'}
            </p>
            <div className="end-actions">
              <button type="button" className="join-btn" onClick={onRejoin}>
                Find another room
              </button>
              <button type="button" className="cancel-btn" onClick={onLeave}>
                Back to start
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
