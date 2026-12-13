import { useEffect, useState } from 'react';
import { Navigate } from 'react-router';
import { ACCOUNT_TYPE_LABELS, API, FIRST_TRANSACTION_PAGE, ROUTES } from '../../constants.ts';
import { api, ApiError } from '../../lib/api.ts';
import type { Account } from '../../types.ts';
import { EMPTY_FILTERS, TransactionFilters } from './TransactionFilters.tsx';
import { transactionsPath } from './transactions-request.ts';
import {
  parseAccounts,
  parseTransactionPage,
  resolveCurrentAccount,
} from './transactions-response.ts';
import { TransactionsTable } from './TransactionsTable.tsx';
import type { TransactionFilters as FilterValues, TransactionPage } from './transactions-types.ts';
import './transactions.css';

type HistoryRequest = {
  kind: 'transactions';
  account: Account;
  filters: FilterValues;
  page: number;
};
type Request = { kind: 'accounts'; previous?: HistoryRequest } | HistoryRequest;
type Result =
  | { status: 'ready'; data: TransactionPage }
  | { status: 'error'; message: string }
  | { status: 'missing' | 'ambiguous' | 'accountUnavailable' | 'signedOut' };

type Load = { request: Request; result: Result | null };

function resultSummary({ items, page, pageSize, total }: TransactionPage): string {
  if (total === 0) return 'No transactions found.';
  if (items.length === 0) return `No transactions on this page. ${total} matching transactions.`;
  const first = (page - FIRST_TRANSACTION_PAGE) * pageSize + FIRST_TRANSACTION_PAGE;
  return `Showing ${first}–${first + (items.length - 1)} of ${total}`;
}

export function TransactionsPage() {
  const [{ request, result }, setLoad] = useState<Load>({
    request: { kind: 'accounts' },
    result: null,
  });

  useEffect(() => {
    let active = true;

    function complete(next: Load) {
      if (!active) return;
      // A new request can be queued before the previous effect has cleaned up.
      setLoad((current) => (current.request === request ? next : current));
    }

    async function load() {
      try {
        if (request.kind === 'accounts') {
          const data = await api<unknown>(API.accounts);
          const current = resolveCurrentAccount(parseAccounts(data));
          if (current.status !== 'ready') {
            complete({ request, result: { status: current.status } });
            return;
          }

          const { account } = current;
          const previous = request.previous;
          complete({
            request: {
              kind: 'transactions',
              account,
              filters: previous?.filters ?? EMPTY_FILTERS,
              page: previous?.account.id === account.id ? previous.page : FIRST_TRANSACTION_PAGE,
            },
            result: null,
          });
          return;
        }

        const { account, filters, page } = request;
        const data = await api<unknown>(transactionsPath(account.id, page, filters));
        complete({
          request,
          result: { status: 'ready', data: parseTransactionPage(data, page, account.id) },
        });
      } catch (error: unknown) {
        if (error instanceof ApiError && error.status === 401) {
          complete({ request, result: { status: 'signedOut' } });
        } else if (
          request.kind === 'transactions' &&
          error instanceof ApiError &&
          error.status === 404
        ) {
          complete({ request, result: { status: 'accountUnavailable' } });
        } else {
          complete({
            request,
            result: {
              status: 'error',
              message: error instanceof Error ? error.message : 'Something went wrong',
            },
          });
        }
      }
    }

    void load();
    return () => {
      active = false;
    };
  }, [request]);

  function load(filters: FilterValues, page: number) {
    if (request.kind === 'transactions') {
      setLoad({ request: { ...request, filters, page }, result: null });
    }
  }

  if (result?.status === 'signedOut') return <Navigate to={ROUTES.login} replace />;

  const accountUnavailable = result?.status === 'accountUnavailable';
  const account = request.kind === 'transactions' && !accountUnavailable ? request.account : null;
  const data = result?.status === 'ready' ? result.data : null;
  const lastPage = data
    ? Math.max(FIRST_TRANSACTION_PAGE, Math.ceil(data.total / data.pageSize))
    : FIRST_TRANSACTION_PAGE;
  const canGoBack = data !== null && data.page > FIRST_TRANSACTION_PAGE;
  const canGoNext = data !== null && data.page < lastPage;

  return (
    <main className="transactions-page">
      <header>
        <h1>Transactions</h1>
        {account && (
          <p>
            {ACCOUNT_TYPE_LABELS.current} ·· {account.numberLast4}
          </p>
        )}
      </header>

      {/* Keep draft edits while a scoped 404 sends us back to account discovery. */}
      <div hidden={!account}>
        <TransactionFilters onApply={(filters) => load(filters, FIRST_TRANSACTION_PAGE)} />
      </div>

      <section className="transactions-card transactions-results" aria-label="Transaction results">
        {data && data.items.length > 0 && <TransactionsTable items={data.items} />}

        {result?.status === 'error' && (
          <div className="transactions-retry">
            <p className="transactions-error" role="alert">
              Could not load {request.kind}. {result.message}
            </p>
            <button
              type="button"
              onClick={() => setLoad({ request: { ...request }, result: null })}
            >
              Retry
            </button>
          </div>
        )}

        {accountUnavailable && request.kind === 'transactions' && (
          <div className="transactions-retry">
            <p className="transactions-error" role="alert">
              Your current account is no longer available. Reload accounts to check for changes.
            </p>
            <button
              type="button"
              onClick={() =>
                setLoad({ request: { kind: 'accounts', previous: request }, result: null })
              }
            >
              Reload accounts
            </button>
          </div>
        )}

        <div className="transactions-footer">
          <p role="status" aria-atomic="true">
            {!result && `Loading ${request.kind}…`}
            {result?.status === 'missing' && 'No current account is available.'}
            {result?.status === 'ambiguous' &&
              'More than one current account was found. Transaction history cannot be shown.'}
            {data && resultSummary(data)}
          </p>
          <nav aria-label="Transaction pages" hidden={!account || result?.status === 'error'}>
            {/* Keep focus on the paging control while a new page loads. */}
            <button
              type="button"
              aria-disabled={!canGoBack}
              onClick={() => {
                if (canGoBack && request.kind === 'transactions') {
                  load(request.filters, Math.min(data.page - 1, lastPage));
                }
              }}
            >
              Previous
            </button>
            <button
              type="button"
              aria-disabled={!canGoNext}
              onClick={() => {
                if (canGoNext && request.kind === 'transactions') {
                  load(request.filters, data.page + 1);
                }
              }}
            >
              Next
            </button>
          </nav>
        </div>
      </section>
    </main>
  );
}
