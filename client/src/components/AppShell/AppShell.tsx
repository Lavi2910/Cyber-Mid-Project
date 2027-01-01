import { useState } from 'react';
import type { ReactNode } from 'react';
import { NavLink, Outlet, useNavigate, useOutletContext } from 'react-router';
import { API, ROUTES } from '../../constants.ts';
import { api, ApiError } from '../../lib/api.ts';
import type { User } from '../../types.ts';
import './app-shell.css';

// Mobile bottom-bar icons: 24px line drawings in the link's own color. Decorative only,
// because the visible label next to each one already names the page.
function NavIcon({ children }: { children: ReactNode }) {
  return (
    <svg className="app-shell__link-icon" viewBox="0 0 24 24" aria-hidden="true">
      {children}
    </svg>
  );
}

// Sidebar links, in the design's order. On mobile (specs/app-shell.md) each shows its icon
// and short label instead of the full label.
const NAV_LINKS = [
  {
    to: ROUTES.overview,
    label: 'Overview',
    shortLabel: 'Overview',
    icon: <path d="M3 10.5 12 3l9 7.5M5 9v12h14V9M10 21v-6h4v6" />,
  },
  {
    to: ROUTES.transfer,
    label: 'Transfer money',
    shortLabel: 'Transfer',
    icon: <path d="M4 7h15m-4-4 4 4-4 4M20 17H5m4-4-4 4 4 4" />,
  },
  {
    to: ROUTES.savings,
    label: 'Savings',
    shortLabel: 'Savings',
    icon: <path d="M3 9h18v10H3zM7 13h10M8 9V6a4 4 0 0 1 8 0v3" />,
  },
  {
    to: ROUTES.transactions,
    label: 'Transactions',
    shortLabel: 'Activity',
    icon: <path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01" />,
  },
  {
    to: ROUTES.support,
    label: 'Support',
    shortLabel: 'Support',
    icon: <path d="M21 12a8.5 8.5 0 0 1-12.3 7.6L3 21l1.5-5.2A8.5 8.5 0 1 1 21 12Z" />,
  },
  {
    to: ROUTES.profile,
    label: 'Profile & security',
    shortLabel: 'Profile',
    icon: <path d="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4 21a8 8 0 0 1 16 0" />,
  },
];

// Layout around every signed-in customer page: sidebar and content. At 768px or less the
// same elements become a top header (logo, Log out) and a bottom bar (links), in CSS only.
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
                  <NavIcon>{link.icon}</NavIcon>
                  {/* Only one label is displayed at a time, so it is also the link's name. */}
                  <span className="app-shell__link-label">{link.label}</span>
                  <span className="app-shell__link-short">{link.shortLabel}</span>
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
