import React, { useRef, useState } from 'react';
import type { Gender } from '../types';

interface LandingCardProps {
  onJoinLive: (gender: Gender, age: number, name: string) => void;
  errorBanner: string | null;
  activeUsers: number;
}

export function LandingCard({
  onJoinLive,
  errorBanner,
  activeUsers,
}: LandingCardProps) {
  const [gender, setGender] = useState<Gender>('boy');
  const [name, setName] = useState('');
  const [ageRaw, setAgeRaw] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const nameInputRef = useRef<HTMLInputElement | null>(null);
  const ageInputRef = useRef<HTMLInputElement | null>(null);
  const suppressSubmitUntilRef = useRef(0);

  const parseValidAge = (): number | null => {
    const parsedAge = Number.parseInt(ageRaw, 10);
    if (!Number.isFinite(parsedAge) || parsedAge < 18 || parsedAge > 99) {
      return null;
    }
    return parsedAge;
  };

  const resolveName = (): string | null => {
    const cleaned = name.replace(/[\r\n\t]/g, ' ').trim().slice(0, 18);
    return cleaned.length > 0 ? cleaned : null;
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (Date.now() < suppressSubmitUntilRef.current || document.activeElement === nameInputRef.current) {
      suppressSubmitUntilRef.current = 0;
      if (!resolveName()) {
        setFormError('Enter your name first.');
        return;
      }
      setFormError(null);
      ageInputRef.current?.focus();
      return;
    }
    const chosenName = resolveName();
    if (!chosenName) {
      setFormError('Enter your name first.');
      return;
    }
    const validAge = parseValidAge();
    if (validAge === null) {
      setFormError('Enter your age (18+).');
      return;
    }
    setFormError(null);
    onJoinLive(gender, validAge, chosenName);
  };

  return (
    <div className="landing-page">
      <main className="landing-main">
        <section className="hero-section">
          <div className="brand-pill">
            <span className="brand-badge-mark" aria-hidden="true">
              <span className="mark-dot mark-green" />
              <span className="mark-dot mark-warm" />
              <span className="mark-dot mark-red" />
            </span>
            <span className="brand-text-wrap">
              <span className="brand-pill-name">
                <span className="brand-num">3</span>
                <span className="brand-rest">some</span>
              </span>
              <span className="brand-pill-sep" aria-hidden="true" />
              <span className="brand-live" aria-live="polite">
                <span
                  className={`presence-dot ${activeUsers === 0 ? 'is-idle' : ''}`}
                  aria-hidden="true"
                />
                <span>{activeUsers === 0 ? '0 active' : `${activeUsers} live`}</span>
              </span>
            </span>
          </div>

          <h1 className="ts-headline">
            <span className="ts-crossed-line">Two girls. One cup.</span>
            <span className="ts-main-headline">Two guys. One girl.</span>
          </h1>
          <p className="ts-sub">
            Impress the girl before the other guy does. Keep her replying to pull her to your side.
            Only one stays, the other gets smoked.
          </p>

          <form className="ts-entry" onSubmit={handleSubmit} noValidate>
            <div className="iam-row">
              <span className="iam-label">I am</span>
              <div
                className="glass-toggle"
                role="radiogroup"
                aria-label="I am"
                data-selected={gender}
              >
                <span className="glass-toggle-thumb" aria-hidden="true" />
                <button
                  type="button"
                  role="radio"
                  aria-checked={gender === 'boy'}
                  className={`glass-toggle-opt ${gender === 'boy' ? 'is-selected' : ''}`}
                  onClick={() => {
                    setGender('boy');
                    setFormError(null);
                  }}
                >
                  Boy
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={gender === 'girl'}
                  className={`glass-toggle-opt ${gender === 'girl' ? 'is-selected' : ''}`}
                  onClick={() => {
                    setGender('girl');
                    setFormError(null);
                  }}
                >
                  Girl
                </button>
              </div>
            </div>

            <div className="ts-inputs-bar">
              <input
                ref={nameInputRef}
                type="text"
                className="glass-pill-input glass-pill-name"
                value={name}
                maxLength={18}
                enterKeyHint="next"
                onChange={(e) => {
                  setName(e.target.value);
                  setFormError(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    e.stopPropagation();
                    suppressSubmitUntilRef.current = Date.now() + 150;
                    if (!resolveName()) {
                      setFormError('Enter your name first.');
                      return;
                    }
                    setFormError(null);
                    ageInputRef.current?.focus();
                  }
                }}
                placeholder="Your name"
                aria-label="Your name"
                autoComplete="nickname"
              />

              <input
                ref={ageInputRef}
                type="number"
                inputMode="numeric"
                enterKeyHint="go"
                min={18}
                max={99}
                value={ageRaw}
                onChange={(e) => {
                  suppressSubmitUntilRef.current = 0;
                  setAgeRaw(e.target.value);
                  setFormError(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    suppressSubmitUntilRef.current = 0;
                  }
                }}
                className="glass-pill-input glass-pill-age"
                placeholder="Enter your age"
                aria-label="Your age"
              />
            </div>

            {(formError || errorBanner) && (
              <p className="form-error" role="alert">
                {formError ?? errorBanner}
              </p>
            )}

            <div className="ts-cta-group">
              <button type="submit" className="liquid-cta-btn">
                <span>Start Chatting</span>
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
                  <path d="M5 12h14M13 5l7 7-7 7" />
                </svg>
              </button>
            </div>
          </form>
        </section>
      </main>

      <footer className="site-footer">
        <span className="footer-credit">Made by Sahil Saleem</span>
        <div className="footer-follow">
          <span>Connect with me on</span>
          <a
            href="https://x.com/sahilsleem"
            target="_blank"
            rel="noreferrer"
            aria-label="Follow on X"
            title="X (@sahilsleem)"
          >
            <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
            </svg>
          </a>
          <a
            href="https://instagram.com/sahilsleem"
            target="_blank"
            rel="noreferrer"
            aria-label="Follow on Instagram"
            title="Instagram (@sahilsleem)"
          >
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <rect x="2" y="2" width="20" height="20" rx="5" ry="5" />
              <circle cx="12" cy="12" r="4" />
              <circle cx="17.5" cy="6.5" r="1" fill="currentColor" stroke="none" />
            </svg>
          </a>
        </div>
      </footer>
    </div>
  );
}
