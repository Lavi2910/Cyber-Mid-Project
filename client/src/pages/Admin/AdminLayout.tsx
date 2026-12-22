import { useState } from 'react';
import { Link, NavLink, Outlet, useNavigate, useOutletContext } from 'react-router';
import { API, ROUTES } from '../../constants.ts';
import { api, ApiError } from '../../lib/api.ts';
import type { User } from '../../types.ts';
import './admin.css';

export function AdminLayout() {
  const user = useOutletContext<User>();
  const navigate = useNavigate();
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState('');

  async function handleLogout() {
    setIsLoggingOut(true);
    setLogoutError('');
    try {
      await api<void>(API.logout, { method: 'POST', expectedStatus: 204 });
      navigate(ROUTES.adminLogin, { replace: true });
    } catch (error: unknown) {
      if (error instanceof ApiError && error.status === 401) {
        navigate(ROUTES.adminLogin, { replace: true });
        return;
      }
      setLogoutError('Could not log out. Try again.');
      setIsLoggingOut(false);
    }
  }

  if (user.role !== 'admin') {
    return (
      <main className="admin-denied">
        <h1>Access denied</h1>
        <p>This area is available to administrators.</p>
        <Link to={ROUTES.home}>Back to home</Link>
      </main>
    );
  }

  return (
    <div className="admin-shell">
      <aside className="admin-sidebar">
        <div className="admin-brand">
          <span className="admin-brand-mark" aria-hidden="true">
            B
          </span>
          <div>
            <strong>Bastion Bank</strong>
            <span>Administration</span>
          </div>
        </div>
        <nav className="admin-nav" aria-label="Administration">
          <NavLink to={ROUTES.admin} end>
            Customers
          </NavLink>
          <NavLink to={ROUTES.adminSupport}>Support</NavLink>
          <NavLink to={ROUTES.adminAudit}>Audit log</NavLink>
        </nav>
        <div className="admin-session">
          <strong>{user.displayName}</strong>
          <span>Administrator</span>
          {logoutError && (
            <p className="admin-logout-error" role="alert">
              {logoutError}
            </p>
          )}
          <button
            type="button"
            className="admin-logout"
            onClick={handleLogout}
            disabled={isLoggingOut}
          >
            {isLoggingOut ? 'Logging out…' : 'Log out'}
          </button>
        </div>
      </aside>
      <main className="admin-main">
        <Outlet context={user} />
      </main>
    </div>
  );
}
