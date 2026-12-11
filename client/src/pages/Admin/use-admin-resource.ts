import { useEffect, useState } from 'react';
import { api } from '../../lib/api.ts';

type Resource<T> =
  { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; data: T };

export function useAdminResource<T>(path: string, delay = 0) {
  const [resource, setResource] = useState<Resource<T>>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    setResource({ status: 'loading' });
    const timer = window.setTimeout(() => {
      api<T>(path)
        .then((data) => {
          if (active) setResource({ status: 'ready', data });
        })
        .catch((error: unknown) => {
          if (active) {
            setResource({
              status: 'error',
              message: error instanceof Error ? error.message : 'Something went wrong.',
            });
          }
        });
    }, delay);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [path, delay, attempt]);

  return { resource, retry: () => setAttempt((current) => current + 1) };
}
