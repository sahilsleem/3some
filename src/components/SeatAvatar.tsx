import type { Role } from '../types';

interface SeatAvatarProps {
  role: Role;
  size?: number;
  className?: string;
}

/**
 * Distinct, editorial minimalist inline SVG avatars for boy1, boy2, and girl.
 */
export function SeatAvatar({ role, size = 22, className = '' }: SeatAvatarProps) {
  if (role === 'girl') {
    return (
      <span
        className={`seat-avatar seat-avatar-girl ${className}`.trim()}
        style={{ width: size, height: size }}
        aria-hidden="true"
      >
        <svg viewBox="0 0 36 36" width={size} height={size} fill="none">
          <defs>
            <linearGradient id="av-girl-bg" x1="0" y1="0" x2="36" y2="36" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#f3d6c4" />
              <stop offset="100%" stopColor="#cfa082" />
            </linearGradient>
          </defs>
          <rect width="36" height="36" rx="18" fill="url(#av-girl-bg)" />
          {/* Flowing long hair silhouette */}
          <path
            d="M9 32c0-7.2 3.8-12 9-12s9 4.8 9 12"
            fill="#4d342a"
          />
          <path
            d="M10.2 21c-.5-6.6 2.8-12.5 7.8-12.5s8.3 5.9 7.8 12.5c-1.8 1.4-4 2.1-7.8 2.1s-6-.7-7.8-2.1Z"
            fill="#4d342a"
          />
          {/* Face & shoulders */}
          <circle cx="18" cy="16.5" r="5.3" fill="#fff4eb" />
          <path d="M12.5 15.8c1.6-2.4 4.1-3.3 7.4-2.8 1.5.2 2.7 1.1 3.5 2.4-.8-3.4-3.1-5.2-5.4-5.2-2.9 0-5.1 2-5.5 5.6Z" fill="#4d342a" />
          <path d="M10.6 34.2c1.2-4.8 4.1-7.2 7.4-7.2s6.2 2.4 7.4 7.2H10.6Z" fill="#fdfbf7" />
        </svg>
      </span>
    );
  }

  if (role === 'boy1') {
    return (
      <span
        className={`seat-avatar seat-avatar-boy1 ${className}`.trim()}
        style={{ width: size, height: size }}
        aria-hidden="true"
      >
        <svg viewBox="0 0 36 36" width={size} height={size} fill="none">
          <defs>
            <linearGradient id="av-b1-bg" x1="0" y1="0" x2="36" y2="36" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#d7e4db" />
              <stop offset="100%" stopColor="#9db9a7" />
            </linearGradient>
          </defs>
          <rect width="36" height="36" rx="18" fill="url(#av-b1-bg)" />
          {/* Boy 1 shoulders & wavy swept hair */}
          <path d="M9.5 34.5c1.5-5.2 4.6-7.8 8.5-7.8s7 2.6 8.5 7.8H9.5Z" fill="#2c3a32" />
          <circle cx="18" cy="17.2" r="5.5" fill="#fff4ea" />
          <path
            d="M12.1 16.5c-.4-4.2 2.4-7.4 6.2-7.4 3.5 0 6.1 2.4 5.9 6.3-.9-1.9-2.8-2.8-5.3-2.5-2.6.3-4.6 1.5-6.8 3.6Z"
            fill="#272524"
          />
          <circle cx="16.2" cy="17.2" r="0.65" fill="#272524" />
          <circle cx="20" cy="17.2" r="0.65" fill="#272524" />
        </svg>
      </span>
    );
  }

  // boy2 — distinct terracotta/slate dusk look + textured short crop
  return (
    <span
      className={`seat-avatar seat-avatar-boy2 ${className}`.trim()}
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <svg viewBox="0 0 36 36" width={size} height={size} fill="none">
        <defs>
          <linearGradient id="av-b2-bg" x1="0" y1="0" x2="36" y2="36" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#e5d7cf" />
            <stop offset="100%" stopColor="#b89b8d" />
          </linearGradient>
        </defs>
        <rect width="36" height="36" rx="18" fill="url(#av-b2-bg)" />
        {/* Boy 2 collar jacket + curly/crop hair */}
        <path d="M9 34.5c1.6-5.3 4.8-7.8 9-7.8s7.4 2.5 9 7.8H9Z" fill="#4e3d36" />
        <path d="M15.4 26.9 18 30.2l2.6-3.3" stroke="#fdfbf7" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="18" cy="17" r="5.4" fill="#f7e4d6" />
        <path
          d="M12.3 15.8c.1-3.5 2.4-6.4 5.8-6.4 3.4 0 5.7 2.8 5.7 6.2-.8-1.4-2.2-2.2-5.7-2.2-3.5 0-4.9.9-5.8 2.4Z"
          fill="#2d2320"
        />
        <rect x="14.5" y="16.4" width="2.2" height="1.1" rx="0.55" fill="#2d2320" />
        <rect x="19.3" y="16.4" width="2.2" height="1.1" rx="0.55" fill="#2d2320" />
      </svg>
    </span>
  );
}
