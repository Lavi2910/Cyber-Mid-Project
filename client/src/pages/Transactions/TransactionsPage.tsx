import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { Navigate } from 'react-router';
import { ACCOUNT_TYPE_LABELS, API, FIRST_TRANSACTION_PAGE, ROUTES } from '../../constants.ts';
import { api, ApiError } from '../../lib/api.ts';
import type { Account } from '../../types.ts';
import { MonthlyStatements } from './MonthlyStatements.tsx';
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
  statementScope: AbortController;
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

  const latestRequest = useRef(request);
  const [signOut] = useState(() => new AbortController());
  const handleUnauthorized = useCallback(
    (error: unknown): boolean => {
      if (!(error instanceof ApiError) || error.status !== 401) return false;
      // Invalidate downloads immediately, before React commits the redirect.
      signOut.abort();
      setLoad((current) => ({ ...current, result: { status: 'signedOut' } }));
      return true;
    },
    [signOut],
  );

  function start(next: Request) {
    if (signOut.signal.aborted) return;
    latestRequest.current = next;
    setLoad({ request: next, result: null });
  }

  useLayoutEffect(() => {
    let active = true;
    const isCurrent = () => active && latestRequest.current === request && !signOut.signal.aborted;

    function complete(next: Load) {
      if (!isCurrent()) return;
      latestRequest.current = next.request;
      setLoad(next);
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
              statementScope: new AbortController(),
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
        if (!isCurrent() || handleUnauthorized(error)) return;
        if (request.kind === 'transactions' && error instanceof ApiError && error.status === 404) {
          request.statementScope.abort();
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
  }, [handleUnauthorized, request, signOut]);

  function load(filters: FilterValues, page: number) {
    if (request.kind === 'transactions') {
      start({ ...request, filters, page });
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

      <div className="transactions-content">
        <section
          className="transactions-card transactions-results"
          aria-label="Transaction results"
        >
          {data && data.items.length > 0 && <TransactionsTable items={data.items} />}

          {result?.status === 'error' && (
            <div className="transactions-retry">
              <p className="transactions-error" role="alert">
                Could not load {request.kind}. {result.message}
              </p>
              <button type="button" onClick={() => start({ ...request })}>
                Retry
              </button>
            </div>
          )}

          {accountUnavailable && request.kind === 'transactions' && (
            <div className="transactions-retry">
              <p className="transactions-error" role="alert">
                Your current account is no longer available. Reload accounts to check for changes.
              </p>
              <button type="button" onClick={() => start({ kind: 'accounts', previous: request })}>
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
        {account && request.kind === 'transactions' && (
          <MonthlyStatements
            key={account.id}
            accountId={account.id}
            accountSignal={request.statementScope.signal}
            signOutSignal={signOut.signal}
            handleUnauthorized={handleUnauthorized}
          />
        )}
      </div>
    </main>
  );
}
