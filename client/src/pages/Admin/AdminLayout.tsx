import { Link, NavLink, Outlet, useOutletContext } from 'react-router';
import { ROUTES } from '../../constants.ts';
import type { User } from '../../types.ts';
import './admin.css';

export function AdminLayout() {
  const user = useOutletContext<User>();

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
        </nav>
        <div className="admin-session">
          <strong>{user.displayName}</strong>
          <span>Administrator</span>
        </div>
      </aside>
      <main className="admin-main">
        <Outlet context={user} />
      </main>
    </div>
  );
}
