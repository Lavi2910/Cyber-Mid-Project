import { useState } from 'react';
import { NavLink, Outlet, useNavigate, useOutletContext } from 'react-router';
import { API, ROUTES } from '../../constants.ts';
import { api, ApiError } from '../../lib/api.ts';
import type { User } from '../../types.ts';
import './app-shell.css';

// Sidebar links, in the design's order.
const NAV_LINKS = [
  { to: ROUTES.overview, label: 'Overview' },
  { to: ROUTES.transfer, label: 'Transfer money' },
  { to: ROUTES.transactions, label: 'Transactions' },
  { to: ROUTES.support, label: 'Support' },
  { to: ROUTES.profile, label: 'Profile & security' },
];

// Layout around every signed-in customer page: training notice, sidebar and content.
export function AppShell() {
  // RequireAuth already loaded the user; pass the same object on so pages can read it.
  const user = useOutletContext<User>();
  const navigate = useNavigate();
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState('');

  async function handleLogout() {
    setIsLoggingOut(true);
    setLogoutError('');
    try {
      // Only 204 confirms the server ended the session; any other 2xx is treated as
      // a failure below, so the user is never sent to Login while still signed in.
      await api<void>(API.logout, { method: 'POST', expectedStatus: 204 });
      // replace: Back should not return to a page of the signed-out session.
      navigate(ROUTES.login, { replace: true });
    } catch (err: unknown) {
      // 401: the server has no session for us any more (expired or ended elsewhere),
      // so we are already logged out.
      if (err instanceof ApiError && err.status === 401) {
        navigate(ROUTES.login, { replace: true });
        return;
      }
      // Stay on the page: never let the user think they are logged out when they are not.
      setLogoutError('Could not log out. Try again.');
      setIsLoggingOut(false);
    }
  }

  return (
    <div className="app-shell">
      <p className="app-shell__notice">
        Bastion Bank is a fictional training app for a security course. Never enter real
        credentials.
      </p>

      <div className="app-shell__body">
        <nav className="app-shell__sidebar" aria-label="Main">
          <div className="app-shell__logo">
            <svg width="28" height="28" viewBox="0 0 24 24" aria-hidden="true">
              <path
                className="app-shell__logo-shield"
                d="M12 2 4 5v6c0 5 3.4 9.3 8 11 4.6-1.7 8-6 8-11V5l-8-3Z"
              />
              <path className="app-shell__logo-check" d="m8.5 12 2.5 2.5 4.5-5" />
            </svg>
            Bastion Bank
          </div>

          <ul className="app-shell__links">
            {NAV_LINKS.map((link) => (
              <li key={link.to}>
                <NavLink to={link.to} className="app-shell__link">
                  {link.label}
                </NavLink>
              </li>
            ))}
          </ul>

          <div className="app-shell__footer">
            {logoutError && (
              <p className="app-shell__error" role="alert">
                {logoutError}
              </p>
            )}
            <button
              type="button"
              className="app-shell__link"
              onClick={handleLogout}
              disabled={isLoggingOut}
            >
              Log out
            </button>
          </div>
        </nav>

        {/* A div, not <main>: each page renders its own <main> and padding. */}
        <div className="app-shell__content">
          <Outlet context={user} />
        </div>
      </div>
    </div>
  );
}
