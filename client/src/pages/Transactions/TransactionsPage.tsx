import { useCallback, useEffect, useRef, useState } from 'react';
import { Navigate } from 'react-router';
import { API, ROUTES } from '../../constants.ts';
import { api, ApiError } from '../../lib/api.ts';
import { MonthlyStatements } from './MonthlyStatements.tsx';
import { EMPTY_FILTERS, TransactionFilters } from './TransactionFilters.tsx';
import { parseTransactionPage } from './transactions-response.ts';
import { TransactionsTable } from './TransactionsTable.tsx';
import type { TransactionFilters as FilterValues, TransactionPage } from './transactions-types.ts';
import './transactions.css';

const FIRST_PAGE = 1;

type Request = { filters: FilterValues; page: number };
type Result = { status: 'ready'; data: TransactionPage } | { status: 'error'; message: string };
type Load = { request: Request; result: Result | null };

function transactionsPath({ filters, page }: Request): string {
  const query = new URLSearchParams({ page: String(page) });
  for (const [key, value] of Object.entries(filters)) {
    if (value) query.set(key, value);
  }
  return `${API.transactions}?${query}`;
}

function resultSummary({ items, page, pageSize, total }: TransactionPage): string {
  if (total === 0) return 'No transactions found.';
  if (items.length === 0) return `No transactions on this page. ${total} matching transactions.`;
  const first = (page - FIRST_PAGE) * pageSize + FIRST_PAGE;
  return `Showing ${first}–${first + items.length - 1} of ${total}`;
}

export function TransactionsPage() {
  const [{ request, result }, setLoad] = useState<Load>({
    request: { filters: EMPTY_FILTERS, page: FIRST_PAGE },
    result: null,
  });
  const latestRequest = useRef(request);
  const [signOut] = useState(() => new AbortController());
  const [signedOut, setSignedOut] = useState(false);

  const handleUnauthorized = useCallback(
    (error: unknown) => {
      if (!(error instanceof ApiError) || error.status !== 401) return false;
      // Block pending download side effects immediately, before React redirects.
      signOut.abort();
      setSignedOut(true);
      return true;
    },
    [signOut],
  );

  useEffect(() => {
    let active = true;

    function complete(result: Result) {
      if (!active) return;
      // A new request can be queued before the previous effect has cleaned up.
      setLoad((current) => (current.request === request ? { request, result } : current));
    }

    api<unknown>(transactionsPath(request))
      .then((data) => parseTransactionPage(data, request.page))
      .then((data) => complete({ status: 'ready', data }))
      .catch((error: unknown) => {
        if (!active || latestRequest.current !== request || handleUnauthorized(error)) return;
        complete({
          status: 'error',
          message: error instanceof ApiError ? error.message : 'Something went wrong',
        });
      });

    return () => {
      active = false;
    };
  }, [handleUnauthorized, request]);

  function load(filters: FilterValues, page: number) {
    const nextRequest = { filters, page };
    latestRequest.current = nextRequest;
    setLoad({ request: nextRequest, result: null });
  }

  if (signedOut) return <Navigate to={ROUTES.login} replace />;

  const data = result?.status === 'ready' ? result.data : null;
  const lastPage = data ? Math.max(FIRST_PAGE, Math.ceil(data.total / data.pageSize)) : FIRST_PAGE;
  const canGoBack = data !== null && data.page > FIRST_PAGE;
  const canGoNext = data !== null && data.page < lastPage;

  return (
    <main className="transactions-page">
      <header>
        <h1>Transactions</h1>
        <p>All accounts</p>
      </header>

      <TransactionFilters onApply={(filters) => load(filters, FIRST_PAGE)} />

      <div className="transactions-content">
        <section
          className="transactions-card transactions-results"
          aria-label="Transaction results"
        >
          {data && data.items.length > 0 && <TransactionsTable items={data.items} />}
          {result?.status === 'error' && (
            <div className="transactions-retry">
              <p className="transactions-error" role="alert">
                Could not load transactions. {result.message}
              </p>
              <button type="button" onClick={() => load(request.filters, request.page)}>
                Retry
              </button>
            </div>
          )}
          <div className="transactions-footer">
            <p role="status" aria-atomic="true">
              {!result && 'Loading transactions…'}
              {data && resultSummary(data)}
            </p>
            <nav aria-label="Transaction pages" hidden={result?.status === 'error'}>
              {/* Keep focus on the paging control while a new page loads. */}
              <button
                type="button"
                aria-disabled={!canGoBack}
                onClick={() => {
                  if (canGoBack) load(request.filters, Math.min(data.page - 1, lastPage));
                }}
              >
                Previous
              </button>
              <button
                type="button"
                aria-disabled={!canGoNext}
                onClick={() => {
                  if (canGoNext) load(request.filters, data.page + 1);
                }}
              >
                Next
              </button>
            </nav>
          </div>
        </section>
        <MonthlyStatements signOutSignal={signOut.signal} handleUnauthorized={handleUnauthorized} />
      </div>
    </main>
  );
}
