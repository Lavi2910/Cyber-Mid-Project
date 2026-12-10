import { LoginForm } from '../../components/LoginForm/LoginForm.tsx';
import { ROUTES } from '../../constants.ts';
import './AdminLoginPage.css';

// Admin login: the same form as customers, but only admins get in (specs/auth-login.md).
export function AdminLoginPage() {
  return (
    <main className="admin-login-page">
      <LoginForm title="Admin login" portal="admin" redirectTo={ROUTES.admin} />
    </main>
  );
}
