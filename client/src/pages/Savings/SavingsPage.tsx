import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Navigate } from 'react-router';
import { API, ROUTES } from '../../constants.ts';
import { api, ApiError } from '../../lib/api.ts';
import { formatUsd } from '../../lib/format.ts';
import {
  dollarsToCents,
  EARLY_REDEMPTION_PERCENT,
  parseCurrentAccounts,
  parseSavings,
  savingsOutcomeUnknown,
  verifyOpening,
  verifyMovement,
  type CurrentAccount,
  type SavingsEntry,
  type SavingsPlan,
} from './savings-data.ts';
import './savings.css';
import { DatePicker } from '../../components/DatePicker/DatePicker.tsx';

const SUGGESTED_NAMES = ['Car', 'House', 'Education', 'Vacation', 'Emergency'];

type Resource =
  | { status: 'loading' }
  | { status: 'uncertain' }
  | { status: 'error'; message: string }
  | { status: 'ready'; savings: SavingsEntry[]; accounts: CurrentAccount[] };

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function tomorrow(): string {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}

export function SavingsPage() {
  const openingDialog = useRef<HTMLDialogElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const [review, setReview] = useState<SavingsEntry | null>(null);
  useEffect(() => {
    if (review) dialog.current?.showModal();
  }, [review]);
  const [resource, setResource] = useState<Resource>({ status: 'loading' });
  const [signedOut, setSignedOut] = useState(false);
  const [name, setName] = useState('');
  const [plan, setPlan] = useState<SavingsPlan>('flexible');
  const [maturityDate, setMaturityDate] = useState('');
  const [openingAmount, setOpeningAmount] = useState('0.00');
  const [accountId, setAccountId] = useState(0);
  const [draftAmounts, setDraftAmounts] = useState<Record<number, string>>({});
  const [pending, setPending] = useState(false);
  const [actionError, setActionError] = useState('');

  // A stale initial request must not unlock a later uncertain operation.
  const loadVersion = useRef(0);
  const load = useCallback(async () => {
    const version = ++loadVersion.current;
    setResource({ status: 'loading' });
    try {
      const [rawSavings, rawAccounts] = await Promise.all([
        api<unknown>(API.savings),
        api<unknown>(API.accounts),
      ]);
      if (version !== loadVersion.current) return;
      const savings = parseSavings(rawSavings);
      const accounts = parseCurrentAccounts(rawAccounts);
      setResource({ status: 'ready', savings, accounts });
      setAccountId((current) =>
        accounts.some((account) => account.id === current) ? current : (accounts[0]?.id ?? 0),
      );
    } catch (error) {
      if (version !== loadVersion.current) return;
      if (error instanceof ApiError && error.status === 401) setSignedOut(true);
      else setResource({ status: 'error', message: message(error) });
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  if (signedOut) return <Navigate to={ROUTES.login} replace />;

  async function run(action: () => Promise<unknown>) {
    if (pending || resource.status !== 'ready') return;
    setPending(true);
    setActionError('');
    try {
      await action();
      await load();
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) setSignedOut(true);
      else if (savingsOutcomeUnknown(error)) {
        setActionError(
          'We could not confirm the operation. Check your balances and activity before submitting again.',
        );
        setResource({ status: 'uncertain' });
      } else {
        setActionError(message(error));
        if (error instanceof ApiError && error.status === 409) await load();
      }
    } finally {
      setPending(false);
    }
  }

  const openingCents = dollarsToCents(openingAmount, plan === 'flexible');

  function openSavings(event: FormEvent) {
    event.preventDefault();
    if (plan === 'fixed' && openingCents === null) {
      setActionError('Enter at least $0.01 for fixed savings.');
      return;
    }
    if (!name.trim() || openingCents === null || accountId === 0) {
      setActionError('Enter a name, current account and valid amount.');
      return;
    }
    if (plan === 'fixed' && !maturityDate) {
      setActionError('Fixed savings require a maturity date.');
      return;
    }
    setActionError('');
    openingDialog.current?.showModal();
  }

  function confirmOpening() {
    if (openingCents === null || pending) return;
    openingDialog.current?.close();
    void run(async () => {
      const result = await api(API.savings, {
        method: 'POST',
        expectedStatus: 201,
        body: {
          fromAccountId: accountId,
          name: name.trim(),
          plan,
          maturityDate: maturityDate || null,
          initialAmountCents: openingCents,
        },
      });
      verifyOpening(result, openingCents, plan, name.trim(), maturityDate || null);
      setName('');
      setPlan('flexible');
      setMaturityDate('');
      setOpeningAmount('0.00');
    });
  }

  function deposit(entry: SavingsEntry) {
    const amountCents = dollarsToCents(draftAmounts[entry.id] ?? '');
    if (amountCents === null || accountId === 0) {
      setActionError('Enter a valid deposit amount.');
      return;
    }
    void run(async () => {
      const result = await api(API.savingsDeposit(entry.id), {
        method: 'POST',
        expectedStatus: 201,
        body: { fromAccountId: accountId, amountCents },
      });
      verifyMovement(result);
      setDraftAmounts((current) => ({ ...current, [entry.id]: '' }));
    });
  }

  function redeem(entry: SavingsEntry) {
    if (accountId === 0) {
      setActionError('Choose a current account.');
      return;
    }
    let amountCents: number | undefined;
    if (entry.plan === 'flexible' && entry.balanceCents > 0) {
      const parsed = dollarsToCents(draftAmounts[entry.id] ?? '');
      if (parsed === null) {
        setActionError('Enter a valid redemption amount.');
        return;
      }
      amountCents = parsed;
    } else {
      setReview(entry);
      return;
    }
    submitRedemption(entry, amountCents);
  }

  function submitRedemption(entry: SavingsEntry, amountCents?: number) {
    void run(async () => {
      const result = await api(API.savingsRedemption(entry.id), {
        method: 'POST',
        expectedStatus: 201,
        body:
          entry.plan === 'fixed'
            ? { toAccountId: accountId, expectedPenaltyCents: entry.penaltyCents }
            : entry.balanceCents === 0
              ? { toAccountId: accountId, closeEmpty: true }
              : { toAccountId: accountId, amountCents },
      });
      verifyMovement(result, {
        amount: amountCents ?? entry.balanceCents,
        plan: entry.plan,
        penaltyCents: entry.penaltyCents,
      });
      setDraftAmounts((current) => ({ ...current, [entry.id]: '' }));
    });
  }

  const closingEmpty = review?.plan === 'flexible' && review.balanceCents === 0;
  const accounts = resource.status === 'ready' ? resource.accounts : [];
  const active =
    resource.status === 'ready' ? resource.savings.filter((item) => item.status === 'active') : [];
  const redeemed =
    resource.status === 'ready'
      ? resource.savings.filter((item) => item.status === 'redeemed')
      : [];

  return (
    <main className="savings-page">
      <header>
        <h1>Savings</h1>
        <p>Open savings for your goals and manage them from your current account.</p>
      </header>

      {actionError && (
        <p className="savings-error" role="alert">
          {actionError}
        </p>
      )}
      {resource.status === 'uncertain' && (
        <button type="button" onClick={load}>
          Reload balances
        </button>
      )}
      {resource.status === 'loading' && <p role="status">Loading savings...</p>}
      {resource.status === 'error' && (
        <div className="savings-error" role="alert">
          <p>{resource.message}</p>
          <button type="button" onClick={load}>
            Retry
          </button>
        </div>
      )}

      {resource.status === 'ready' && (
        <>
          <section className="savings-panel" aria-labelledby="open-savings-title">
            <h2 id="open-savings-title">Open savings</h2>
            <form className="savings-form" onSubmit={openSavings}>
              <label>
                Name
                <input
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  maxLength={60}
                  required
                />
              </label>
              <div className="savings-suggestions" aria-label="Suggested names">
                {SUGGESTED_NAMES.map((suggestion) => (
                  <button type="button" key={suggestion} onClick={() => setName(suggestion)}>
                    {suggestion}
                  </button>
                ))}
              </div>
              <label>
                Plan
                <select
                  value={plan}
                  onChange={(event) => {
                    setPlan(event.target.value as SavingsPlan);
                    setMaturityDate('');
                  }}
                >
                  <option value="flexible">Flexible - add and redeem money</option>
                  <option value="fixed">Fixed - no more deposits, full redemption only</option>
                </select>
              </label>
              {plan === 'fixed' && (
                <DatePicker
                  label="Maturity date"
                  required
                  value={maturityDate}
                  minimum={tomorrow()}
                  onChange={setMaturityDate}
                />
              )}
              <label>
                Fund from
                <select
                  value={accountId}
                  onChange={(event) => setAccountId(Number(event.target.value))}
                  required
                >
                  {accounts.map((account) => (
                    <option key={account.id} value={account.id}>
                      Current account {account.numberLast4} - {formatUsd(account.balanceCents)}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                {plan === 'fixed' ? 'Savings amount' : 'Opening amount'} (USD)
                <input
                  inputMode="decimal"
                  value={openingAmount}
                  onChange={(event) => setOpeningAmount(event.target.value)}
                  required
                />
              </label>
              <button type="submit" disabled={pending || accounts.length === 0}>
                {pending ? 'Saving...' : 'Open savings'}
              </button>
            </form>
          </section>

          <section aria-labelledby="active-savings-title">
            <h2 id="active-savings-title">Active savings</h2>
            {active.length === 0 && <p>No active savings yet.</p>}
            <div className="savings-grid">
              {active.map((entry) => (
                <article className="savings-card" key={entry.id}>
                  <h3>{entry.name}</h3>
                  <p className="savings-balance">{formatUsd(entry.balanceCents)}</p>
                  <p>{entry.plan === 'flexible' ? 'Flexible' : 'Fixed'}</p>
                  <p>{entry.maturityDate ? `Matures ${entry.maturityDate}` : 'No maturity date'}</p>
                  {entry.plan === 'flexible' && (
                    <label>
                      Amount (USD)
                      <input
                        inputMode="decimal"
                        disabled={pending}
                        value={draftAmounts[entry.id] ?? ''}
                        onChange={(event) =>
                          setDraftAmounts((current) => ({
                            ...current,
                            [entry.id]: event.target.value,
                          }))
                        }
                      />
                    </label>
                  )}
                  <div className="savings-actions">
                    {entry.plan === 'flexible' && (
                      <button type="button" disabled={pending} onClick={() => deposit(entry)}>
                        Add money
                      </button>
                    )}
                    <button type="button" disabled={pending} onClick={() => redeem(entry)}>
                      {entry.plan === 'fixed'
                        ? 'Redeem in full'
                        : entry.balanceCents === 0
                          ? 'Close savings'
                          : 'Redeem'}
                    </button>
                  </div>
                </article>
              ))}
            </div>
          </section>

          {redeemed.length > 0 && (
            <section aria-labelledby="redeemed-savings-title">
              <h2 id="redeemed-savings-title">Redeemed savings</h2>
              <ul>
                {redeemed.map((entry) => (
                  <li key={entry.id}>
                    {entry.name} - redeemed {entry.redeemedAt?.slice(0, 10)}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
      <dialog ref={openingDialog} className="savings-review" aria-labelledby="opening-title">
        <h2 id="opening-title">Open savings?</h2>
        <dl>
          <dt>Name</dt>
          <dd>{name.trim()}</dd>
          <dt>Fund from</dt>
          <dd>Current ·· {accounts.find((account) => account.id === accountId)?.numberLast4}</dd>
          <dt>Plan</dt>
          <dd>{plan === 'fixed' ? 'Fixed' : 'Flexible'}</dd>
          <dt>Maturity date</dt>
          <dd>{maturityDate || 'None'}</dd>
          {plan === 'fixed' && (
            <>
              <dt>Early redemption fee</dt>
              <dd>{EARLY_REDEMPTION_PERCENT}%</dd>
            </>
          )}
          <dt>Opening deposit</dt>
          <dd>{formatUsd(openingCents ?? 0)}</dd>
        </dl>
        <div className="savings-actions">
          <button type="button" onClick={() => openingDialog.current?.close()}>
            Cancel
          </button>
          <button type="button" disabled={pending} onClick={confirmOpening}>
            Confirm opening
          </button>
        </div>
      </dialog>
      <dialog
        className="savings-review"
        ref={dialog}
        aria-labelledby="redeem-title"
        onClose={() => setReview(null)}
      >
        {review && (
          <>
            <h2 id="redeem-title">
              {closingEmpty
                ? 'Close savings?'
                : review.penaltyCents > 0
                  ? 'Redeem early?'
                  : 'Redeem in full?'}
            </h2>
            {closingEmpty ? (
              <p>
                Close <strong>{review.name}</strong>? The balance is zero. No money will move.
              </p>
            ) : (
              <>
                <p>
                  Redeeming <strong>{review.name}</strong> will close this savings plan and return
                  the proceeds to your current account.
                </p>
                <dl>
                  <dt>Balance</dt>
                  <dd>{formatUsd(review.balanceCents)}</dd>
                  {review.penaltyCents > 0 && (
                    <>
                      <dt>Early redemption fee ({EARLY_REDEMPTION_PERCENT}%)</dt>
                      <dd>-{formatUsd(review.penaltyCents)}</dd>
                    </>
                  )}
                  <dt>You receive</dt>
                  <dd>{formatUsd(review.balanceCents - review.penaltyCents)}</dd>
                </dl>
              </>
            )}
            <div className="savings-actions">
              <button type="button" onClick={() => dialog.current?.close()}>
                Cancel
              </button>
              <button
                type="button"
                disabled={pending}
                onClick={() => {
                  dialog.current?.close();
                  submitRedemption(review);
                }}
              >
                {closingEmpty ? 'Close savings' : 'Redeem in full'}
              </button>
            </div>
          </>
        )}
      </dialog>
    </main>
  );
}
