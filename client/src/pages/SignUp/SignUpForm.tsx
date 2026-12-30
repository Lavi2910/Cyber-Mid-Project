import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { API, ROUTES } from '../../constants.ts';
import { api, ApiError } from '../../lib/api.ts';
import { buildSignUp, type SignUpDraft, type SignUpErrors } from './sign-up-form.ts';
// Same card, fields and button as the login form.
import '../../components/LoginForm/LoginForm.css';
import './SignUpForm.css';

const FIELDS = [
  { name: 'displayName', label: 'Full name', type: 'text', autoComplete: 'name' },
  { name: 'username', label: 'Username', type: 'text', autoComplete: 'username' },
  { name: 'email', label: 'Email', type: 'email', autoComplete: 'email' },
  { name: 'phone', label: 'Phone', type: 'tel', autoComplete: 'tel' },
  { name: 'password', label: 'Password', type: 'password', autoComplete: 'new-password' },
  {
    name: 'confirmPassword',
    label: 'Confirm password',
    type: 'password',
    autoComplete: 'new-password',
  },
] as const;

const EMPTY_DRAFT: SignUpDraft = {
  displayName: '',
  username: '',
  email: '',
  phone: '',
  password: '',
  confirmPassword: '',
};

export function SignUpForm() {
  const navigate = useNavigate();
  const [draft, setDraft] = useState(EMPTY_DRAFT);
  const [errors, setErrors] = useState<SignUpErrors>({});
  const [serverError, setServerError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  function editField(name: keyof SignUpDraft, value: string) {
    setDraft((current) => ({ ...current, [name]: value }));
    setErrors((current) => ({ ...current, [name]: undefined }));
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setServerError('');
    const signUp = buildSignUp(draft);
    if (signUp.status === 'invalid') {
      setErrors(signUp.errors);
      return;
    }

    setErrors({});
    setSubmitting(true);
    try {
      await api(API.signUp, { method: 'POST', body: signUp.body, expectedStatus: 201 });
      navigate(ROUTES.overview, { replace: true });
    } catch (err: unknown) {
      // The server's message is safe to show ("Username is already taken" on 409).
      setServerError(err instanceof ApiError ? err.message : 'Something went wrong');
      setSubmitting(false);
    }
  }

  // noValidate: our own messages show under each field instead of the browser's popups.
  return (
    <form className="login-form" onSubmit={handleSubmit} noValidate>
      <h2 className="login-form__title">Open an account</h2>

      {FIELDS.map(({ name, label, type, autoComplete }) => {
        const error = errors[name];
        return (
          <div className="login-form__field" key={name}>
            <label htmlFor={name}>{label}</label>
            <input
              id={name}
              type={type}
              autoComplete={autoComplete}
              autoCapitalize={name === 'username' ? 'none' : undefined}
              value={draft[name]}
              onChange={(e) => editField(name, e.target.value)}
              required
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? `${name}-error` : undefined}
            />
            {error && (
              <p id={`${name}-error`} className="sign-up-form__field-error" role="alert">
                {error}
              </p>
            )}
          </div>
        );
      })}

      <button className="login-form__submit" type="submit" disabled={submitting}>
        {submitting ? 'Opening account…' : 'Open account'}
      </button>

      {serverError && (
        <p className="login-form__error" role="alert">
          {serverError}
        </p>
      )}

      <p className="login-page__signup">
        Already have an account? <Link to={ROUTES.login}>Log in</Link>
      </p>
    </form>
  );
}
