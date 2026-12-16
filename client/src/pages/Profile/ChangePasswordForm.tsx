import { useLayoutEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Navigate } from 'react-router';
import {
  API,
  NEW_PASSWORD_MIN_CODE_POINTS,
  PASSWORD_CHANGE_ERRORS,
  ROUTES,
} from '../../constants.ts';
import { api } from '../../lib/api.ts';
import { buildPasswordChange, classifyPasswordChangeError } from './password-change.ts';
import type { PasswordField, PasswordFieldErrors } from './password-change.ts';

const PASSWORD_FIELDS = [
  { name: 'currentPassword', label: 'Current password', autoComplete: 'current-password' },
  { name: 'newPassword', label: 'New password', autoComplete: 'new-password' },
  { name: 'confirmPassword', label: 'Confirm new password', autoComplete: 'new-password' },
] as const;

type ChangeStatus = 'idle' | 'pending' | 'updated' | 'signedOut' | 'rejected' | 'unconfirmed';

function passwordValue(form: HTMLFormElement, name: PasswordField): string {
  const input = form.elements.namedItem(name);
  return input instanceof HTMLInputElement ? input.value : '';
}

export function ChangePasswordForm() {
  const [errors, setErrors] = useState<PasswordFieldErrors>({});
  const [status, setStatus] = useState<ChangeStatus>('idle');
  const pendingRequest = useRef<symbol | null>(null);
  const pending = status === 'pending';

  useLayoutEffect(
    () => () => {
      pendingRequest.current = null;
    },
    [],
  );

  useLayoutEffect(() => {
    // Keep duplicate submissions locked out until the result has rendered.
    if (!pending) pendingRequest.current = null;
  });

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pendingRequest.current) return;

    // Read the live controls so password-manager autofill needs no React change event.
    const form = event.currentTarget;
    const change = buildPasswordChange({
      currentPassword: passwordValue(form, 'currentPassword'),
      newPassword: passwordValue(form, 'newPassword'),
      confirmPassword: passwordValue(form, 'confirmPassword'),
    });
    if (change.status === 'invalid') {
      setErrors(change.errors);
      setStatus('idle');
      return;
    }

    const request = Symbol();
    pendingRequest.current = request;
    setErrors({});
    setStatus('pending');

    try {
      await api<void>(API.profilePassword, {
        method: 'POST',
        body: change.body,
        expectedStatus: 204,
        rejectRedirects: true,
      });
      if (pendingRequest.current !== request) return;
      form.reset();
      setStatus('updated');
    } catch (error: unknown) {
      if (pendingRequest.current !== request) return;
      const outcome = classifyPasswordChangeError(error);
      if (outcome === 'incorrectCurrentPassword') {
        setErrors({ currentPassword: `${PASSWORD_CHANGE_ERRORS.incorrectCurrentPassword}.` });
        setStatus('idle');
      } else {
        setStatus(outcome);
      }
    }
  }

  function editField(field: PasswordField) {
    if (pendingRequest.current) return;
    setErrors((current) => ({
      ...current,
      [field]: undefined,
      ...(field === 'newPassword' ? { confirmPassword: undefined } : {}),
    }));
    setStatus('idle');
  }

  if (status === 'signedOut') return <Navigate to={ROUTES.login} replace />;

  return (
    <form
      className="profile-card profile-password"
      aria-labelledby="change-password"
      method="post"
      onSubmit={submit}
      noValidate
    >
      <h2 id="change-password">Change password</h2>
      <fieldset className="profile-fields" disabled={pending} aria-labelledby="change-password">
        {PASSWORD_FIELDS.map(({ name, label, autoComplete }) => {
          const id = `profile-${name}`;
          const error = errors[name];
          const descriptions = [
            error && `${id}-error`,
            name === 'newPassword' && 'profile-password-hint',
          ].filter(Boolean);

          return (
            <div className="profile-field" key={name}>
              <label htmlFor={id}>{label}</label>
              <input
                id={id}
                name={name}
                type="password"
                autoComplete={autoComplete}
                required
                aria-invalid={error ? true : undefined}
                aria-describedby={descriptions.join(' ') || undefined}
                onChange={() => editField(name)}
              />
              {error && (
                <p id={`${id}-error`} className="profile-error" role="alert">
                  {error}
                </p>
              )}
            </div>
          );
        })}
        <p id="profile-password-hint">At least {NEW_PASSWORD_MIN_CODE_POINTS} characters.</p>
      </fieldset>
      <div className="profile-actions">
        <button type="submit" disabled={pending}>
          Update password
        </button>
        <p className="profile-status" role="status" aria-atomic="true">
          {pending && 'Updating password…'}
          {status === 'updated' && 'Password updated.'}
        </p>
      </div>
      {status === 'rejected' && (
        <p className="profile-error" role="alert">
          The password change was rejected. Check your entries and try again.
        </p>
      )}
      {status === 'unconfirmed' && (
        <p className="profile-error" role="alert">
          Could not confirm the password change.
        </p>
      )}
    </form>
  );
}
