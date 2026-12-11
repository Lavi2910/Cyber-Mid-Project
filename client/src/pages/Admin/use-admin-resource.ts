import { useEffect, useState } from 'react';
import { api } from '../../lib/api.ts';
import { classifyAdminResourceError } from './admin-customers-data.ts';

type Resource<T> =
  { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; data: T };

type AdminResourceOptions<T> = {
  delay?: number;
  parse: (value: unknown) => T;
  onUnauthorized: () => void;
  onForbidden: () => void;
};

export function useAdminResource<T>(path: string, options: AdminResourceOptions<T>) {
  const { delay = 0, parse, onUnauthorized, onForbidden } = options;
  const [resource, setResource] = useState<Resource<T>>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    setResource({ status: 'loading' });
    const timer = window.setTimeout(() => {
      api<unknown>(path)
        .then((data) => {
          if (active) setResource({ status: 'ready', data: parse(data) });
        })
        .catch((error: unknown) => {
          if (active) {
            const action = classifyAdminResourceError(error);
            if (action === 'login') {
              onUnauthorized();
              return;
            }
            if (action === 'home') {
              onForbidden();
              return;
            }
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
  }, [path, delay, parse, onUnauthorized, onForbidden, attempt]);

  return { resource, retry: () => setAttempt((current) => current + 1) };
}
