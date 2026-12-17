import { useLayoutEffect, useState } from 'react';
import { Navigate } from 'react-router';
import { API, ROUTES } from '../../constants.ts';
import { api, ApiError } from '../../lib/api.ts';
import { parseProfile } from './profile-details.ts';
import type { Profile } from './profile-details.ts';
import { ProfileForm } from './ProfileForm.tsx';
import './profile.css';

type ProfileLoad =
  { status: 'loading' | 'error' | 'signedOut' } | { status: 'ready'; profile: Profile };

export function ProfilePage() {
  const [load, setLoad] = useState<ProfileLoad>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useLayoutEffect(() => {
    let active = true;

    api<unknown>(API.profile)
      .then((data) => {
        if (active) setLoad({ status: 'ready', profile: parseProfile(data) });
      })
      .catch((error: unknown) => {
        if (!active) return;
        setLoad({
          status: error instanceof ApiError && error.status === 401 ? 'signedOut' : 'error',
        });
      });

    return () => {
      active = false;
    };
  }, [attempt]);

  if (load.status === 'signedOut') return <Navigate to={ROUTES.login} replace />;

  return (
    <main className="profile-page">
      <h1>Profile &amp; security</h1>
      <div className="profile-layout">
        {load.status === 'ready' ? (
          <ProfileForm initialProfile={load.profile} />
        ) : (
          <section className="profile-card" aria-labelledby="personal-details">
            <h2 id="personal-details">Personal details</h2>
            {load.status === 'loading' ? (
              <p role="status">Loading profile…</p>
            ) : (
              <>
                <p className="profile-error" role="alert">
                  Could not load your profile.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setLoad({ status: 'loading' });
                    setAttempt((current) => current + 1);
                  }}
                >
                  Retry
                </button>
              </>
            )}
          </section>
        )}

        <div className="profile-security">
          <section className="profile-card" aria-labelledby="change-password">
            <h2 id="change-password">Change password</h2>
            <p>Not available here yet. Reserved for CMP-17.</p>
          </section>
          <section className="profile-card" aria-labelledby="two-step-verification">
            <h2 id="two-step-verification">Two-step verification</h2>
            <p>Unavailable.</p>
          </section>
          <section className="profile-card" aria-labelledby="active-sessions">
            <h2 id="active-sessions">Active sessions</h2>
            <p>Unavailable.</p>
          </section>
        </div>
      </div>
    </main>
  );
}
