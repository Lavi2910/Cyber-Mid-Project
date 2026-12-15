import { useEffect, useState } from 'react';
import { Navigate, Outlet } from 'react-router';
import { API, ROUTES } from '../../constants.ts';
import { api, ApiError } from '../../lib/api.ts';
import type { User } from '../../types.ts';

type AuthState =
  | { status: 'loading' }
  | { status: 'signedIn'; user: User }
  | { status: 'signedOut' }
  | { status: 'error'; message: string };

// Layout route around signed-in pages: shows them only when the server says we are
// logged in. The server still checks every API call; this just picks the right screen.
export function RequireAuth({ loginPath = ROUTES.login }: { loginPath?: string }) {
  const [state, setState] = useState<AuthState>({ status: 'loading' });

  useEffect(() => {
    api<{ user: User }>(API.me)
      .then(({ user }) => setState({ status: 'signedIn', user }))
      .catch((err: unknown) => {
        if (err instanceof ApiError && err.status === 401) {
          setState({ status: 'signedOut' });
        } else {
          setState({ status: 'error', message: err instanceof Error ? err.message : String(err) });
        }
      });
  }, []);

  if (state.status === 'loading') return <p>Loading…</p>;
  if (state.status === 'signedOut') return <Navigate to={loginPath} replace />;
  if (state.status === 'error') return <p role="alert">{state.message}</p>;
  return <Outlet context={state.user} />;
}
