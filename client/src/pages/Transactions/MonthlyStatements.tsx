import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { API } from '../../constants.ts';
import { api, apiBlob, ApiError } from '../../lib/api.ts';
import { formatStatementMonth, statementFilename, statementsForAccount } from './statements.ts';
import type { Statement } from './statements.ts';

type Props = {
  accountId: number;
  accountSignal: AbortSignal;
  signOutSignal: AbortSignal;
  handleUnauthorized: (error: unknown) => boolean;
};

type ListState = { statements: Statement[] } | { error: string } | null;
type DownloadState = { status: 'pending' } | { status: 'error'; message: string };

function savePdf(blob: Blob, filename: string) {
  const anchor = document.createElement('a');
  const url = URL.createObjectURL(blob);
  try {
    anchor.href = url;
    anchor.download = filename;
    document.body.append(anchor);
    anchor.click();
  } finally {
    anchor.remove();
    // Let the browser pick up the download before releasing its source.
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }
}

export function MonthlyStatements({
  accountId,
  accountSignal,
  signOutSignal,
  handleUnauthorized,
}: Props) {
  const [list, setList] = useState<ListState>(null);
  const [attempt, setAttempt] = useState(0);
  const [downloads, setDownloads] = useState<Partial<Record<number, DownloadState>>>({});
  const pending = useRef(new Set<number>());
  const mounted = useRef(false);

  // A download must become inert at unmount, before passive effect cleanup.
  useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    const isCurrent = () =>
      active && mounted.current && !accountSignal.aborted && !signOutSignal.aborted;

    api<unknown>(API.statements)
      .then((data) => statementsForAccount(data, accountId))
      .then((statements) => {
        if (isCurrent()) setList({ statements });
      })
      .catch((error: unknown) => {
        if (!isCurrent() || handleUnauthorized(error)) return;
        setList({ error: error instanceof Error ? error.message : 'Something went wrong' });
      });

    return () => {
      active = false;
    };
  }, [accountId, accountSignal, attempt, handleUnauthorized, signOutSignal]);

  async function download(statement: Statement) {
    const { id } = statement;
    const isCurrent = () => mounted.current && !accountSignal.aborted && !signOutSignal.aborted;
    if (!isCurrent() || pending.current.has(id)) return;

    pending.current.add(id);
    setDownloads((current) => ({ ...current, [id]: { status: 'pending' } }));

    let failure: DownloadState | undefined;
    try {
      const blob = await apiBlob(API.statementDownload(id));
      if (isCurrent()) savePdf(blob, statementFilename(statement));
    } catch (error: unknown) {
      if (isCurrent() && !handleUnauthorized(error)) {
        failure = {
          status: 'error',
          message: error instanceof ApiError ? error.message : 'Something went wrong',
        };
      }
    } finally {
      pending.current.delete(id);
      if (isCurrent()) {
        setDownloads((current) => ({ ...current, [id]: failure }));
      }
    }
  }

  const statements = list && 'statements' in list ? list.statements : null;

  return (
    <section className="transactions-card monthly-statements" aria-labelledby="statements-heading">
      <h2 id="statements-heading">Statements</h2>
      <p role="status">
        {!list && 'Loading statements…'}
        {statements?.length === 0 && 'No statements available'}
      </p>
      {list && 'error' in list && (
        <div className="transactions-retry">
          <p className="transactions-error" role="alert">
            Could not load statements. {list.error}
          </p>
          <button
            type="button"
            aria-label="Retry loading statements"
            onClick={() => {
              setList(null);
              setAttempt((current) => current + 1);
            }}
          >
            Retry
          </button>
        </div>
      )}
      {statements && statements.length > 0 && (
        <ul>
          {statements.map((statement) => {
            const month = formatStatementMonth(statement.month);
            const state = downloads[statement.id];
            const downloading = state?.status === 'pending';
            const failed = state?.status === 'error';
            const action = downloading ? 'Downloading' : failed ? 'Retry download' : 'Download';
            return (
              <li key={statement.id}>
                <div className="statement-row">
                  <time dateTime={statement.month.slice(0, 7)}>{month}</time>
                  <button
                    className="statement-download"
                    type="button"
                    aria-label={`${action} statement for ${month} (PDF)`}
                    aria-disabled={downloading}
                    onClick={() => void download(statement)}
                  >
                    <svg
                      width="16"
                      height="16"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M12 3v12M7 10l5 5 5-5M5 21h14" />
                    </svg>
                    {failed ? 'Retry PDF' : 'PDF'}
                  </button>
                </div>
                <p role="status">{downloading && `Downloading ${month} statement…`}</p>
                {failed && (
                  <p className="transactions-error" role="alert">
                    Could not download the {month} statement. {state.message}
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
