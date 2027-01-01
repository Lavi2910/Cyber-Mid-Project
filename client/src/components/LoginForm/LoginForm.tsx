import { useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router';
import { API, ROUTES } from '../../constants.ts';
import { api, ApiError } from '../../lib/api.ts';
import './LoginForm.css';

type LoginFormProps = {
  title: string;
  portal: 'customer' | 'admin';
  // Where to go after a successful login.
  redirectTo: string;
  // Extra content at the bottom of the card (e.g. "Open an account").
  children?: ReactNode;
};

// Shared by the customer and admin login pages (specs/auth-login.md).
export function LoginForm({ title, portal, redirectTo, children }: LoginFormProps) {
  const navigate = useNavigate();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      await api(API.login, { method: 'POST', body: { username, password, remember, portal } });
      navigate(redirectTo, { replace: true });
    } catch (err: unknown) {
      // The server's message is safe to show ("Wrong username or password" on 401).
      setError(err instanceof ApiError ? err.message : 'Something went wrong');
      setSubmitting(false);
    }
  }

  return (
    <form className="login-form" onSubmit={handleSubmit}>
      <h2 className="login-form__title">{title}</h2>

      <div className="login-form__field">
        <label htmlFor="username">Username</label>
        <input
          id="username"
          type="text"
          autoComplete="username"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          required
        />
      </div>

      <div className="login-form__field">
        <div className="login-form__label-row">
          <label htmlFor="password">Password</label>
          {/* Static for now (out of scope in the spec). */}
          {/* Only customers can reset their password (specs/forgot-password.md). */}
          {portal === 'customer' && <Link to={ROUTES.forgotPassword}>Forgot password?</Link>}
        </div>
        <input
          id="password"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
        />
      </div>

      <label className="login-form__remember">
        <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
        Keep me logged in on this device
      </label>

      <button className="login-form__submit" type="submit" disabled={submitting}>
        {submitting ? 'Logging in…' : 'Log in'}
      </button>

      {error && (
        <p className="login-form__error" role="alert">
          {error}
        </p>
      )}

      {children}
    </form>
  );
}
