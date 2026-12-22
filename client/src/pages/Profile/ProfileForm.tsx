import { useLayoutEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Navigate } from 'react-router';
import { API, PROFILE_INVALID_CHARACTERS, ROUTES } from '../../constants.ts';
import { api, ApiError } from '../../lib/api.ts';
import {
  buildProfileUpdate,
  INVALID_PROFILE_CHARACTERS_MESSAGE,
  parseProfile,
  profileDraft,
  profileInitials,
  PROFILE_FIELDS,
} from './profile-details.ts';
import type { Profile, ProfileErrors, ProfileField } from './profile-details.ts';

const FIELD_DETAILS = {
  displayName: { label: 'Display name', inputMode: 'text', autoComplete: 'name' },
  email: { label: 'Email', inputMode: 'email', autoComplete: 'email' },
  phone: { label: 'Phone', inputMode: 'tel', autoComplete: 'tel' },
  address: { label: 'Address', inputMode: 'text', autoComplete: 'street-address' },
} as const;

type SaveStatus = 'idle' | 'saving' | 'saved' | 'unconfirmed' | 'signedOut';

export function ProfileForm({ initialProfile }: { initialProfile: Profile }) {
  const [saved, setSaved] = useState(initialProfile);
  const [draft, setDraft] = useState(() => profileDraft(initialProfile));
  const [errors, setErrors] = useState<ProfileErrors>({});
  const [feedback, setFeedback] = useState<{ status: SaveStatus }>({ status: 'idle' });
  const pendingSave = useRef<symbol | null>(null);
  const saveStatus = feedback.status;
  const edit = buildProfileUpdate(saved, draft);
  const saving = saveStatus === 'saving';

  useLayoutEffect(
    () => () => {
      pendingSave.current = null;
    },
    [],
  );

  useLayoutEffect(() => {
    // Keep the synchronous submit lock until the updated form or error has rendered.
    if (feedback.status !== 'saving') pendingSave.current = null;
  }, [feedback]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pendingSave.current || edit.status === 'unchanged') return;
    if (edit.status === 'invalid') {
      setErrors(edit.errors);
      setFeedback({ status: 'idle' });
      return;
    }

    const request = Symbol();
    pendingSave.current = request;
    setErrors({});
    setFeedback({ status: 'saving' });

    try {
      const data = await api<unknown>(API.profile, { method: 'PATCH', body: edit.update });
      if (pendingSave.current !== request) return;
      const profile = parseProfile(data);
      setSaved(profile);
      setDraft(profileDraft(profile));
      setFeedback({ status: 'saved' });
    } catch (error: unknown) {
      if (pendingSave.current !== request) return;
      setFeedback({
        status: error instanceof ApiError && error.status === 401 ? 'signedOut' : 'unconfirmed',
      });
    }
  }

  function editField(field: ProfileField, value: string) {
    if (pendingSave.current) return;
    setDraft((current) => ({ ...current, [field]: value }));
    setErrors((current) => ({ ...current, [field]: undefined }));
    if (saveStatus === 'saved') setFeedback({ status: 'idle' });
  }

  function rejectInvalidInsertion(field: ProfileField, text: string): boolean {
    // Text inputs can strip pasted line breaks before onChange sees them.
    if (!PROFILE_INVALID_CHARACTERS.test(text)) return false;
    setErrors((current) => ({ ...current, [field]: INVALID_PROFILE_CHARACTERS_MESSAGE }));
    if (saveStatus === 'saved') setFeedback({ status: 'idle' });
    return true;
  }

  if (saveStatus === 'signedOut') return <Navigate to={ROUTES.login} replace />;

  return (
    <form className="profile-card" aria-labelledby="personal-details" onSubmit={save} noValidate>
      <h2 id="personal-details">Personal details</h2>
      <div className="profile-identity">
        <span className="profile-avatar" aria-hidden="true">
          {profileInitials(saved)}
        </span>
        <dl>
          <dt>Saved display name</dt>
          <dd>{saved.displayName}</dd>
          <dt>Username</dt>
          <dd>{saved.username}</dd>
        </dl>
      </div>

      <fieldset className="profile-fields" disabled={saving} aria-labelledby="personal-details">
        {PROFILE_FIELDS.map((field) => {
          const { label, inputMode, autoComplete } = FIELD_DETAILS[field];
          const id = `profile-${field}`;
          const error = errors[field];

          return (
            <div className="profile-field" key={field}>
              <label htmlFor={id}>{label}</label>
              <input
                id={id}
                name={field}
                type="text"
                inputMode={inputMode}
                autoComplete={autoComplete}
                required={field !== 'address'}
                value={draft[field]}
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? `${id}-error` : undefined}
                onChange={(event) => editField(field, event.target.value)}
                onPaste={(event) => {
                  if (rejectInvalidInsertion(field, event.clipboardData.getData('text/plain'))) {
                    event.preventDefault();
                  }
                }}
                onDrop={(event) => {
                  if (rejectInvalidInsertion(field, event.dataTransfer.getData('text/plain'))) {
                    event.preventDefault();
                  }
                }}
              />
              {error && (
                <p id={`${id}-error`} className="profile-error" role="alert">
                  {error}
                </p>
              )}
            </div>
          );
        })}
      </fieldset>

      <div className="profile-actions">
        <button type="submit" disabled={saving || edit.status === 'unchanged'}>
          Save changes
        </button>
        <p className="profile-status" role="status" aria-atomic="true">
          {saving && 'Saving changes…'}
          {saveStatus === 'saved' && 'Profile changes saved.'}
        </p>
      </div>

      {saveStatus === 'unconfirmed' && (
        <p className="profile-error" role="alert">
          Could not confirm the save. Your edits are still here; you can try again.
        </p>
      )}
    </form>
  );
}
