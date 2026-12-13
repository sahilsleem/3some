import React, { useState } from 'react';
import type { Gender, Theme } from '../types';

interface LandingCardProps {
  theme: Theme;
  onToggleTheme: () => void;
  onJoinLive: (gender: Gender, age: number) => void;
  onStartDemo: (gender: Gender, age: number) => void;
  errorBanner: string | null;
}

export function LandingCard({
  theme,
  onToggleTheme,
  onJoinLive,
  onStartDemo,
  errorBanner,
}: LandingCardProps) {
  const [gender, setGender] = useState<Gender | null>(null);
  const [ageRaw, setAgeRaw] = useState('21');
  const [formError, setFormError] = useState<string | null>(null);

  const validateAndRun = (callback: (g: Gender, a: number) => void) => {
    if (!gender) {
      setFormError('Pick Boy or Girl first.');
      return;
    }
    const parsedAge = Number.parseInt(ageRaw, 10);
    if (!Number.isFinite(parsedAge) || parsedAge < 18 || parsedAge > 99) {
      setFormError('Enter an age between 18 and 99.');
      return;
    }
    setFormError(null);
    callback(gender, parsedAge);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    validateAndRun(onJoinLive);
  };

  return (
    <>
      <header className="topbar">
        <button type="button" className="wordmark" aria-label="3some home">
          <span className="wordmark-text">
            <span className="wordmark-num">3</span>some
          </span>
        </button>

        <button
          type="button"
          className="icon-btn"
          onClick={onToggleTheme}
          aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          title={theme === 'dark' ? 'Light mode' : 'Dark mode'}
        >
          {theme === 'dark' ? (
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
              <circle cx="12" cy="12" r="4" />
              <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" />
            </svg>
          ) : (
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
              <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
            </svg>
          )}
        </button>
      </header>

      <main className="landing-body">
        <section className="hero-copy">
          <h1 className="hero-headline">
            two boys, one girl,
            <br />
            <em>one stays.</em>
          </h1>
          <p className="hero-sub">
            Three strangers drop into one live chat. Only replies from her score points — when time
            runs out, one boy stays with her and the other gets smoked. Zero accounts, nothing saved
            after you leave.
          </p>
        </section>

        <form className="entry-card" onSubmit={handleSubmit} noValidate>
          <div>
            <span className="field-label">You are</span>
            <div className="gender-grid" role="radiogroup" aria-label="Select gender">
              <button
                type="button"
                role="radio"
                aria-checked={gender === 'boy'}
                className={`gender-pill ${gender === 'boy' ? 'is-selected' : ''}`}
                onClick={() => {
                  setGender('boy');
                  setFormError(null);
                }}
              >
                <span className="gender-title">Boy</span>
                <span className="gender-hint">Earn her replies</span>
              </button>

              <button
                type="button"
                role="radio"
                aria-checked={gender === 'girl'}
                className={`gender-pill ${gender === 'girl' ? 'is-selected' : ''}`}
                onClick={() => {
                  setGender('girl');
                  setFormError(null);
                }}
              >
                <span className="gender-title">Girl</span>
                <span className="gender-hint">Reply picks the winner</span>
              </button>
            </div>
          </div>

          <div>
            <label htmlFor="age-input" className="field-label">
              Age
            </label>
            <div className="age-row">
              <input
                id="age-input"
                type="number"
                inputMode="numeric"
                min={18}
                max={99}
                value={ageRaw}
                onChange={(e) => {
                  setAgeRaw(e.target.value);
                  setFormError(null);
                }}
                className="age-input"
                placeholder="21"
              />
              <span className="age-note">18+ · nothing stored</span>
            </div>
          </div>

          {(formError || errorBanner) && (
            <p className="form-error" role="alert">
              {formError ?? errorBanner}
            </p>
          )}

          <button type="submit" className="join-btn">
            Join chat
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M5 12h14M13 5l7 7-7 7" />
            </svg>
          </button>
        </form>

        <div className="landing-foot">
          <span>No tracking · wiped on exit</span>
          <button
            type="button"
            className="text-link-btn"
            onClick={() => validateAndRun(onStartDemo)}
          >
            Try solo demo
          </button>
        </div>
      </main>
    </>
  );
}
