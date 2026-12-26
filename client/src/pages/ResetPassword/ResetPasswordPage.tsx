import { useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router';
import { LoginLayout } from '../../components/LoginLayout/LoginLayout.tsx';
import { API, NEW_PASSWORD_MIN_CODE_POINTS, ROUTES } from '../../constants.ts';
import { api, ApiError } from '../../lib/api.ts';
import '../../components/LoginForm/LoginForm.css';

// Opened from the reset link: /reset-password?token=... (specs/forgot-password.md).
export function ResetPasswordPage() {
  const [searchParams] = useSearchParams();
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    if (newPassword !== confirmPassword) {
      setError('Passwords do not match');
      return;
    }

    setSubmitting(true);
    try {
      await api<void>(API.resetPassword, {
        method: 'POST',
        body: { token: searchParams.get('token') ?? '', newPassword },
        expectedStatus: 204,
      });
      setDone(true);
    } catch (err: unknown) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <LoginLayout
      title="Choose a new password."
      text="After you change it, you will be logged out on all your devices."
    >
      {done ? (
        <div className="login-form">
          <h2 className="login-form__title" role="status">
            Password changed
          </h2>
          <Link to={ROUTES.login}>Log in</Link>
        </div>
      ) : (
        <form className="login-form" onSubmit={handleSubmit}>
          <h2 className="login-form__title">Reset password</h2>

          <div className="login-form__field">
            <label htmlFor="new-password">New password</label>
            <input
              id="new-password"
              type="password"
              autoComplete="new-password"
              aria-describedby="new-password-hint"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              required
            />
            <p id="new-password-hint" className="login-form__message">
              At least {NEW_PASSWORD_MIN_CODE_POINTS} characters.
            </p>
          </div>

          <div className="login-form__field">
            <label htmlFor="confirm-password">Confirm new password</label>
            <input
              id="confirm-password"
              type="password"
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              required
            />
          </div>

          <button className="login-form__submit" type="submit" disabled={submitting}>
            {submitting ? 'Saving…' : 'Change password'}
          </button>

          {error && (
            <p className="login-form__error" role="alert">
              {error}
            </p>
          )}
        </form>
      )}
    </LoginLayout>
  );
}
