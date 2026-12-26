import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { LoginLayout } from '../../components/LoginLayout/LoginLayout.tsx';
import { API, ROUTES } from '../../constants.ts';
import { api, ApiError } from '../../lib/api.ts';
import '../../components/LoginForm/LoginForm.css';

// Asks for a password reset link (specs/forgot-password.md).
export function ForgotPasswordPage() {
  const [username, setUsername] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage('');
    setError('');
    setSubmitting(true);
    try {
      const data = await api<{ message: string }>(API.forgotPassword, {
        method: 'POST',
        body: { username },
      });
      setMessage(data.message);
    } catch (err: unknown) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <LoginLayout
      title="Forgot your password?"
      text="Type your username and we will send you a link to choose a new one."
    >
      <form className="login-form" onSubmit={handleSubmit}>
        <h2 className="login-form__title">Forgot password</h2>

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

        <button className="login-form__submit" type="submit" disabled={submitting}>
          {submitting ? 'Sending…' : 'Send reset link'}
        </button>

        {message && (
          <p className="login-form__message" role="status">
            {message}
          </p>
        )}
        {error && (
          <p className="login-form__error" role="alert">
            {error}
          </p>
        )}

        <Link to={ROUTES.login}>Back to log in</Link>
      </form>
    </LoginLayout>
  );
}
