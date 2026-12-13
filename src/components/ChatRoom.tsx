import React, { useEffect, useRef, useState } from 'react';
import {
  MAX_ATTRACTION,
  type ChatMessage,
  type Role,
  type RoomMembers,
  type RoomStatus,
} from '../types';
import { displayMemberName } from '../utils/demoBot';
import { SeatAvatar } from './SeatAvatar';

interface ChatRoomProps {
  myRole: Role;
  status: RoomStatus;
  members: RoomMembers;
  attraction: number;
  winner?: 'boy1' | 'boy2';
  endReason?: string;
  messages: ChatMessage[];
  notice: string | null;
  onSendMessage: (text: string, replyToId?: string) => void;
  onLeave: () => void;
  onRejoin: () => void;
}

function lerpChannel(a: number, b: number, t: number): number {
  return Math.round(a + (b - a) * t);
}

/**
 * Progressive green (ahead) / red (behind) bubble styling across -4..+4 attraction.
 * Uses direct RGB interpolation so every browser shows clear real-time shift.
 */
function momentumStyle(
  role: 'boy1' | 'boy2',
  attraction: number,
  isMine: boolean,
): React.CSSProperties | undefined {
  const edge = role === 'boy1' ? -attraction : attraction;
  if (edge === 0) return undefined;

  const rawRatio = Math.min(1, Math.abs(edge) / MAX_ATTRACTION);
  const strength = Math.pow(rawRatio, 0.92);
  const isWinning = edge > 0;

  if (isMine) {
    const base: [number, number, number] = [39, 37, 36];
    const target: [number, number, number] = isWinning ? [28, 126, 78] : [170, 48, 42];
    const r = lerpChannel(base[0], target[0], strength);
    const g = lerpChannel(base[1], target[1], strength);
    const b = lerpChannel(base[2], target[2], strength);
    return {
      backgroundColor: `rgb(${r}, ${g}, ${b})`,
      borderColor: 'transparent',
    };
  }

  const rgb = isWinning ? '38, 138, 88' : '188, 58, 50';
  const bgAlpha = 0.08 + strength * 0.25;
  const borderAlpha = 0.24 + strength * 0.52;

  return {
    backgroundColor: `rgba(${rgb}, ${bgAlpha.toFixed(3)})`,
    borderColor: `rgba(${rgb}, ${borderAlpha.toFixed(3)})`,
  };
}

function seatPillStyle(
  role: 'boy1' | 'boy2',
  attraction: number,
  winner: 'boy1' | 'boy2' | undefined,
): React.CSSProperties | undefined {
  const effectiveEdge =
    winner === role
      ? MAX_ATTRACTION
      : winner && winner !== role
        ? -MAX_ATTRACTION
        : role === 'boy1'
          ? -attraction
          : attraction;

  if (effectiveEdge === 0) return undefined;

  const rawRatio = Math.min(1, Math.abs(effectiveEdge) / MAX_ATTRACTION);
  const strength = Math.pow(rawRatio, 0.92);
  const isWinning = effectiveEdge > 0;
  const rgb = isWinning ? '34, 134, 84' : '186, 56, 48';

  return {
    backgroundColor: `rgba(${rgb}, ${(0.12 + strength * 0.24).toFixed(3)})`,
    borderColor: `rgba(${rgb}, ${(0.32 + strength * 0.5).toFixed(3)})`,
    color: `rgba(${rgb}, ${(0.84 + strength * 0.16).toFixed(3)})`,
  };
}

interface SwipeMessageProps {
  msg: ChatMessage;
  myRole: Role;
  members: RoomMembers;
  attraction: number;
  isFirstInGroup: boolean;
  isLastInGroup: boolean;
  isHighlighted: boolean;
  onReply: (msg: ChatMessage) => void;
  onJumpToMessage: (messageId: string) => void;
}

function SwipeMessageRow({
  msg,
  myRole,
  members,
  attraction,
  isFirstInGroup,
  isLastInGroup,
  isHighlighted,
  onReply,
  onJumpToMessage,
}: SwipeMessageProps) {
  const [dragX, setDragX] = useState(0);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const triggeredRef = useRef(false);

  if (msg.senderRole === 'system') {
    return <div className="ig-join-line">{msg.text}</div>;
  }

  const isMine = msg.senderRole === myRole;
  const isGirl = msg.senderRole === 'girl';
  const senderLabel = displayMemberName(msg.senderRole, members, msg.senderName);
  const bubbleTint =
    msg.senderRole === 'boy1' || msg.senderRole === 'boy2'
      ? momentumStyle(msg.senderRole, attraction, isMine)
      : undefined;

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

    if (dy > 24 && Math.abs(dx) < dy) {
      touchStartRef.current = null;
      setDragX(0);
      return;
    }

    if (dx > 8) {
      const clamped = Math.min(54, dx * 0.7);
      setDragX(clamped);
      if (clamped >= 40 && !triggeredRef.current) {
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

  const replyTargetName = msg.replyTo
    ? msg.replyTo.senderRole === myRole
      ? 'you'
      : displayMemberName(msg.replyTo.senderRole, members, msg.replyTo.senderName)
    : '';

  const showOutsideName = !isMine && (isFirstInGroup || Boolean(msg.replyTo));

  const groupClass = `${isFirstInGroup ? 'is-group-start' : 'is-group-mid'} ${isLastInGroup ? 'is-group-end' : ''}`;

  return (
    <div
      id={`msg-${msg.id}`}
      className={`ig-row ${isMine ? 'is-mine' : 'is-theirs'} ${isFirstInGroup ? 'has-gap' : 'is-stacked'}`}
    >
      <div
        className="ig-swipe-wrap"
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
              opacity: Math.min(1, dragX / 38),
              transform: `scale(${0.75 + Math.min(0.35, dragX / 110)})`,
            }}
            aria-hidden="true"
          >
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
              <path d="M9 14 4 9l5-5" />
              <path d="M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5v0a5.5 5.5 0 0 1-5.5 5.5H11" />
            </svg>
          </span>
        )}

        {!isMine && (
          <div className="ig-avatar-col">
            {isLastInGroup ? (
              <SeatAvatar role={msg.senderRole} size={24} />
            ) : (
              <span className="ig-avatar-spacer" aria-hidden="true" />
            )}
          </div>
        )}

        <div className="ig-msg-col">
          {msg.replyTo ? (
            <div className={`ig-reply-context ${isMine ? 'is-mine' : ''}`}>
              <span className="ig-reply-who">
                {isMine ? `You replied to ${replyTargetName}` : `${senderLabel} replied to ${replyTargetName}`}
              </span>
              <button
                type="button"
                className="ig-quoted-pill"
                onClick={() => onJumpToMessage(msg.replyTo!.id)}
              >
                {msg.replyTo.snippet}
              </button>
            </div>
          ) : (
            showOutsideName && <span className="ig-sender-name">{senderLabel}</span>
          )}

          <div className="ig-bubble-line">
            <div
              className={`ig-bubble ${groupClass} ${isMine ? 'is-mine' : ''} ${isGirl ? 'is-girl' : ''} ${isHighlighted ? 'is-highlighted' : ''}`}
              style={bubbleTint}
            >
              <p className="ig-text">{msg.text}</p>
            </div>

            <button
              type="button"
              className="reply-action-btn"
              aria-label={`Reply to ${senderLabel}`}
              onClick={() => onReply(msg)}
              title="Reply"
            >
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M9 14 4 9l5-5" />
                <path d="M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5v0a5.5 5.5 0 0 1-5.5 5.5H11" />
              </svg>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function ChatRoom({
  myRole,
  status,
  members,
  attraction,
  winner,
  endReason,
  messages,
  notice,
  onSendMessage,
  onLeave,
  onRejoin,
}: ChatRoomProps) {
  const [draft, setDraft] = useState('');
  const [replyingTo, setReplyingTo] = useState<ChatMessage | null>(null);
  const [highlightedId, setHighlightedId] = useState<string | null>(null);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages.length]);

  const isSmoked = status === 'decided' && winner && myRole !== 'girl' && myRole !== winner;
  const isClosed = status === 'closed';
  const isWaitingPeers = status === 'waiting_peers';
  const composerDisabled = Boolean(isSmoked || isClosed || isWaitingPeers);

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

  const boy1Name = members.boy1?.name ?? '…';
  const boy2Name = members.boy2?.name ?? '…';
  const girlName = members.girl?.name ?? '…';

  const effectiveAttraction =
    winner === 'boy1'
      ? -MAX_ATTRACTION
      : winner === 'boy2'
        ? MAX_ATTRACTION
        : attraction;
  const rawRatio = effectiveAttraction === 0 ? 0 : Math.min(1, Math.abs(effectiveAttraction) / MAX_ATTRACTION);
  const easedPull = Math.pow(rawRatio, 0.92) * Math.sign(effectiveAttraction);
  const girlLeftPct = 50 + easedPull * 31;
  const girlTinted = Math.abs(easedPull) > 0.05;

  return (
    <div className="chat-shell">
      <header className="chat-floating-top">
        <div className="chat-top-row">
          <button type="button" className="wordmark" onClick={onLeave} title="Leave chat">
            <span className="wordmark-text">
              <span className="wordmark-num">3</span>some
            </span>
          </button>
        </div>

        <div className="magnet-float-bar" aria-label="Attraction momentum">
          <span
            className="seat-pill seat-boy"
            style={seatPillStyle('boy1', attraction, winner)}
          >
            <SeatAvatar role="boy1" size={18} />
            <span className="seat-label">{boy1Name}</span>
          </span>

          <div className="magnet-rail">
            <span className="magnet-line" aria-hidden="true" />
            <span
              className={`seat-pill seat-girl ${girlTinted ? 'is-pulled' : ''}`}
              style={{ left: `${girlLeftPct}%` }}
            >
              <SeatAvatar role="girl" size={18} />
              <span className="seat-label">{girlName}</span>
            </span>
          </div>

          <span
            className="seat-pill seat-boy"
            style={seatPillStyle('boy2', attraction, winner)}
          >
            <SeatAvatar role="boy2" size={18} />
            <span className="seat-label">{boy2Name}</span>
          </span>
        </div>
      </header>

      <div ref={scrollRef} className="chat-scroll">
        {messages.map((msg, idx) => {
          const prev = idx > 0 ? messages[idx - 1] : undefined;
          const next = idx < messages.length - 1 ? messages[idx + 1] : undefined;
          const isFirstInGroup =
            msg.senderRole === 'system' ||
            !prev ||
            prev.senderRole !== msg.senderRole;
          const isLastInGroup =
            msg.senderRole === 'system' ||
            !next ||
            next.senderRole !== msg.senderRole ||
            Boolean(next.replyTo);

          return (
            <SwipeMessageRow
              key={msg.id}
              msg={msg}
              myRole={myRole}
              members={members}
              attraction={attraction}
              isFirstInGroup={isFirstInGroup}
              isLastInGroup={isLastInGroup}
              isHighlighted={highlightedId === msg.id}
              onReply={handleSelectReply}
              onJumpToMessage={handleJump}
            />
          );
        })}
      </div>

      <div className="tg-composer-wrap">
        <div className="tg-composer-inner">
          {notice && <div className="inline-banner">{notice}</div>}

          {replyingTo && replyingTo.senderRole !== 'system' && (
            <div className="tg-reply-dock">
              <div className="tg-reply-copy">
                <span className="tg-reply-author">
                  Reply to {displayMemberName(replyingTo.senderRole, members, replyingTo.senderName)}
                </span>
                <span className="tg-reply-snippet">{replyingTo.text}</span>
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

          <form className="tg-bar" onSubmit={handleSubmit}>
            <button
              type="button"
              className="tg-leave-circle"
              onClick={onLeave}
              aria-label="Leave chat"
              title="Leave chat"
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M15 21h4a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2h-4" />
                <polyline points="8 17 3 12 8 7" />
                <line x1="3" y1="12" x2="15" y2="12" />
              </svg>
            </button>

            <div className="tg-pill-field">
              <input
                ref={inputRef}
                type="text"
                className="tg-input"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder={isWaitingPeers ? 'Joining room…' : 'Message'}
                maxLength={360}
                disabled={composerDisabled}
              />
            </div>

            <button
              type="submit"
              className={`tg-send-btn ${draft.trim().length > 0 ? 'is-ready' : ''}`}
              aria-label="Send"
              disabled={composerDisabled || draft.trim().length === 0}
            >
              <svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor">
                <path d="M3.4 20.4 20.85 12.92a1 1 0 0 0 0-1.84L3.4 3.6a1 1 0 0 0-1.39 1.07l1.04 5.66c.08.45.45.8.91.85l9.19 1.02-9.19 1.02a1 1 0 0 0-.91.85l-1.04 5.66a1 1 0 0 0 1.39 1.07Z" />
              </svg>
            </button>
          </form>
        </div>
      </div>

      {(isSmoked || isClosed) && (
        <div className="end-overlay" role="dialog" aria-modal="true">
          <div className="end-card">
            <h2 className="end-title">
              {isSmoked ? 'You have no game.' : 'Room closed.'}
            </h2>
            {!isSmoked && (
              <p className="end-copy">
                {endReason ?? 'Someone left the room.'}
              </p>
            )}
            <div className="end-actions">
              <button type="button" className="liquid-cta-btn" onClick={onRejoin}>
                Try again
              </button>
              <button type="button" className="cancel-btn" onClick={onLeave}>
                Back
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
