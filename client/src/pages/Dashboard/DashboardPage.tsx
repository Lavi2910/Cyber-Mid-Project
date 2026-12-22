import { useEffect, useState } from 'react';
import { Link, Navigate, useOutletContext } from 'react-router';
import {
  AFTERNOON_START_HOUR,
  API,
  EVENING_START_HOUR,
  RECENT_ACTIVITY_LIMIT,
  ROUTES,
} from '../../constants.ts';
import { api, ApiError } from '../../lib/api.ts';
import type { Account, User } from '../../types.ts';
import { parseSavings } from '../Savings/savings-data.ts';
import { AccountCards } from './AccountCards.tsx';
import { RecentActivity } from './RecentActivity.tsx';
import type { RecentTransaction, TransactionsPage } from './dashboard-types.ts';
import './dashboard.css';

// Each section has its own state, so one failed request never hides the other section.
type AccountsState =
  | { status: 'loading' }
  | { status: 'ready'; accounts: Account[] }
  | { status: 'error'; message: string }
  | { status: 'signedOut' };

type ActivityState =
  | { status: 'loading' }
  | { status: 'ready'; transactions: RecentTransaction[] }
  | { status: 'error'; message: string }
  | { status: 'signedOut' };

function greeting(hour: number): string {
  if (hour < AFTERNOON_START_HOUR) return 'Good morning';
  if (hour < EVENING_START_HOUR) return 'Good afternoon';
  return 'Good evening';
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function isSignedOut(error: unknown): boolean {
  return error instanceof ApiError && error.status === 401;
}

export function DashboardPage() {
  // AppShell passes on the user that RequireAuth loaded; no extra /auth/me call.
  const user = useOutletContext<User>();
  const [accounts, setAccounts] = useState<AccountsState>({ status: 'loading' });
  const [activity, setActivity] = useState<ActivityState>({ status: 'loading' });

  const [names, setNames] = useState(new Map<number, string>());
  useEffect(() => {
    // Ignore answers that arrive after the page has been left.
    let isCurrent = true;

    // Keep balance cards available even if the optional names fail to load.
    api<unknown>(API.savings)
      .then(parseSavings)
      .then((entries) => {
        if (isCurrent)
          setNames(
            new Map(
              entries
                .filter((entry) => entry.status === 'active')
                .map((entry) => [entry.accountId, entry.name]),
            ),
          );
      })
      .catch((error) => {
        if (isCurrent && isSignedOut(error)) setAccounts({ status: 'signedOut' });
      });

    api<Account[]>(API.accounts)
      .then((data) => isCurrent && setAccounts({ status: 'ready', accounts: data }))
      .catch((error: unknown) => {
        if (!isCurrent) return;
        setAccounts(
          isSignedOut(error)
            ? { status: 'signedOut' }
            : { status: 'error', message: errorMessage(error) },
        );
      });

    // No accountId: page 1 covers all of the user's accounts, newest first (CMP-13 contract).
    api<TransactionsPage>(`${API.transactions}?page=1`)
      .then((data) => {
        if (!isCurrent) return;
        const transactions = data.items.slice(0, RECENT_ACTIVITY_LIMIT);
        setActivity({ status: 'ready', transactions });
      })
      .catch((error: unknown) => {
        if (!isCurrent) return;
        setActivity(
          isSignedOut(error)
            ? { status: 'signedOut' }
            : { status: 'error', message: errorMessage(error) },
        );
      });

    return () => {
      isCurrent = false;
    };
  }, []);

  // An expired session is handled the same way as in RequireAuth: back to Login.
  if (accounts.status === 'signedOut' || activity.status === 'signedOut') {
    return <Navigate to={ROUTES.login} replace />;
  }

  const firstName = user.displayName.split(' ')[0];

  return (
    <main className="dashboard">
      <header className="dashboard__header">
        <div>
          <h1 className="dashboard__title">
            {greeting(new Date().getHours())}, {firstName}
          </h1>
          <p className="dashboard__subtitle">Customer ID {user.id}</p>
        </div>
        <div className="dashboard__header-actions">
          <Link to={ROUTES.transfer} className="dashboard__button dashboard__button--primary">
            New transfer
          </Link>
          <Link to={ROUTES.transactions} className="dashboard__button">
            Statements
          </Link>
        </div>
      </header>

      <section aria-label="Accounts">
        {accounts.status === 'loading' && <p className="dashboard__status">Loading…</p>}
        {accounts.status === 'error' && (
          <p className="dashboard__error" role="alert">
            {accounts.message}
          </p>
        )}
        {accounts.status === 'ready' && <AccountCards names={names} accounts={accounts.accounts} />}
      </section>

      <div className="dashboard__columns">
        <section className="dashboard__card" aria-labelledby="recent-activity-title">
          <div className="dashboard__card-header">
            <h2 id="recent-activity-title" className="dashboard__card-title">
              Recent activity
            </h2>
            <Link to={ROUTES.transactions} className="dashboard__link">
              View all
            </Link>
          </div>
          {activity.status === 'loading' && <p className="dashboard__status">Loading…</p>}
          {activity.status === 'error' && (
            <p className="dashboard__error" role="alert">
              {activity.message}
            </p>
          )}
          {activity.status === 'ready' && <RecentActivity transactions={activity.transactions} />}
        </section>

        <div className="dashboard__side">
          <section className="dashboard__card" aria-labelledby="quick-actions-title">
            <h2 id="quick-actions-title" className="dashboard__card-title">
              Quick actions
            </h2>
            <div className="dashboard__quick-actions">
              <Link to={ROUTES.transfer} className="dashboard__quick-action">
                Send money
              </Link>
              <Link to={ROUTES.transactions} className="dashboard__quick-action">
                Download statement
              </Link>
              <Link to={ROUTES.profile} className="dashboard__quick-action">
                Update contact details
              </Link>
            </div>
          </section>

          {/* Static for now: it does not call the tickets API (see specs/dashboard.md). */}
          <section className="dashboard__card" aria-labelledby="messages-title">
            <div className="dashboard__card-header">
              <h2 id="messages-title" className="dashboard__card-title">
                Messages
              </h2>
              <span className="dashboard__badge">1 new</span>
            </div>
            <p className="dashboard__message">Support replied to “Card declined abroad”.</p>
            <Link to={ROUTES.support} className="dashboard__link">
              Open conversation
            </Link>
          </section>
        </div>
      </div>
    </main>
  );
}
