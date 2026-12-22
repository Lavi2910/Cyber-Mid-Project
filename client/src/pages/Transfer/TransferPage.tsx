import { useCallback, useEffect, useRef, useState } from 'react';
import { Navigate } from 'react-router';
import { API, ROUTES } from '../../constants.ts';
import { api, ApiError } from '../../lib/api.ts';
import { DailyLimitCard } from './DailyLimitCard.tsx';
import { DetailsForm } from './DetailsForm.tsx';
import type { SubmitError } from './DetailsForm.tsx';
import { DoneStep } from './DoneStep.tsx';
import { ReviewStep } from './ReviewStep.tsx';
import { SavedPayees } from './SavedPayees.tsx';
import { TransferSteps } from './TransferSteps.tsx';
import {
  accountsLoaded,
  accountsLoadFailed,
  createRequestCounter,
  transferSourceAccounts,
} from './transfer-accounts.ts';
import type { AccountsState } from './transfer-accounts.ts';
import {
  EMPTY_FORM,
  normalizeAccountNumber,
  toTransferRequest,
  validateTransfer,
} from './transfer-form.ts';
import type { FieldErrors, FormValues, TransferDraft } from './transfer-form.ts';
import type { Payee, Step, TransferAccount, TransferResult } from './transfer-types.ts';
import './transfer.css';
import { parseTransferResponse } from './transfer-response.ts';

// Accounts and payees load separately, so a payees error never blocks typing a number.
type Loadable<T> =
  { status: 'loading' } | { status: 'ready'; data: T } | { status: 'error'; message: string };

// The first wrong field gets the focus, in the order they appear on screen.
const FIELD_IDS = {
  toAccountNumber: 'transfer-to',
  amount: 'transfer-amount',
  description: 'transfer-reference',
} as const;

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function isSignedOut(error: unknown): boolean {
  return error instanceof ApiError && error.status === 401;
}

// No answer, or a server failure: the transfer may or may not have happened.
function isUncertain(error: unknown): boolean {
  return (
    !(error instanceof ApiError) ||
    error.status === 0 ||
    (error.status >= 200 && error.status < 300) ||
    error.status >= 500
  );
}

export function TransferPage() {
  const [accounts, setAccounts] = useState<AccountsState>({ status: 'loading' });
  // One counter for the page's whole life: only the newest accounts request may change it.
  const [accountsRequests] = useState(createRequestCounter);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [payees, setPayees] = useState<Loadable<Payee[]>>({ status: 'loading' });
  const [isSignedOutNow, setIsSignedOutNow] = useState(false);

  const [step, setStep] = useState<Step>('details');
  const [values, setValues] = useState<FormValues>(EMPTY_FORM);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [draft, setDraft] = useState<TransferDraft | null>(null);
  const [result, setResult] = useState<TransferResult | null>(null);
  const [submitError, setSubmitError] = useState<SubmitError | null>(null);
  const [isSending, setIsSending] = useState(false);

  // A ref as well as the disabled button: a fast double click can arrive before React
  // re-renders, and a money transfer must be sent at most once per click on Confirm.
  const isSendingRef = useRef(false);
  const isMountedRef = useRef(true);
  // Where focus goes after a step change, so screen reader users hear what happened.
  const focusRef = useRef<HTMLElement | null>(null);
  const shouldMoveFocusRef = useRef(false);

  useEffect(() => {
    if (!shouldMoveFocusRef.current) return;
    shouldMoveFocusRef.current = false;
    focusRef.current?.focus();
  });

  const loadAccounts = useCallback(async () => {
    const requestId = accountsRequests.start();
    setIsRefreshing(true);
    try {
      const data = await api<TransferAccount[]>(API.accounts);
      if (isMountedRef.current && accountsRequests.isLatest(requestId)) {
        setAccounts(accountsLoaded(data));
      }
    } catch (error) {
      if (!isMountedRef.current) return;
      // An ended session ends it for every request, old or new.
      if (isSignedOut(error)) {
        setIsSignedOutNow(true);
        return;
      }
      if (accountsRequests.isLatest(requestId)) {
        setAccounts((current) => accountsLoadFailed(current, errorMessage(error)));
      }
    } finally {
      if (isMountedRef.current && accountsRequests.isLatest(requestId)) setIsRefreshing(false);
    }
  }, [accountsRequests]);

  useEffect(() => {
    isMountedRef.current = true;
    loadAccounts();
    api<Payee[]>(API.payees)
      .then((data) => isMountedRef.current && setPayees({ status: 'ready', data }))
      .catch((error: unknown) => {
        if (!isMountedRef.current) return;
        if (isSignedOut(error)) setIsSignedOutNow(true);
        else setPayees({ status: 'error', message: errorMessage(error) });
      });
    return () => {
      isMountedRef.current = false;
    };
  }, [loadAccounts]);

  // An expired session is handled the same way as on the Dashboard: back to Login.
  if (isSignedOutNow) return <Navigate to={ROUTES.login} replace />;

  // Ordinary transfers may leave only a current account. Savings use their dedicated page and
  // credit cards are never a source of cash transfers.
  const accountList = accounts.status === 'ready' ? transferSourceAccounts(accounts.data) : [];
  const isOutdated = accounts.status === 'ready' && accounts.isOutdated;
  // The chosen account, or the first one. After a reload the same account stays chosen.
  const account =
    accountList.find((candidate) => candidate.id === values.fromAccountId) ?? accountList[0];
  const payeeList = payees.status === 'ready' ? payees.data : [];
  const destination = draft?.toAccountNumber ?? normalizeAccountNumber(values.toAccountNumber);
  // Derived, never stored: editing the number can never leave a stale payee name behind.
  const payeeName = payeeList.find((payee) => payee.accountNumber === destination)?.name ?? null;
  // In Review and Done, the side card shows the account of the transfer, not the form's.
  const limitAccount =
    (draft && accountList.find((candidate) => candidate.id === draft.account.id)) ?? account;

  function moveFocusAfterRender() {
    shouldMoveFocusRef.current = true;
  }

  function changeField(field: 'toAccountNumber' | 'amount' | 'description', value: string) {
    setValues((current) => ({ ...current, [field]: value }));
    setErrors((current) => ({ ...current, [field]: undefined }));
  }

  function selectPayee(payee: Payee) {
    changeField('toAccountNumber', payee.accountNumber);
  }

  function review() {
    if (!account || submitError?.isUncertain) return;
    setSubmitError(null);
    const checked = validateTransfer(values, account);
    if ('errors' in checked) {
      setErrors(checked.errors);
      const firstWrong = (Object.keys(FIELD_IDS) as (keyof typeof FIELD_IDS)[]).find(
        (field) => checked.errors[field],
      );
      if (firstWrong) document.getElementById(FIELD_IDS[firstWrong])?.focus();
      return;
    }
    setErrors({});
    setDraft(checked.draft);
    setStep('review');
    moveFocusAfterRender();
  }

  function edit() {
    setDraft(null);
    setStep('details');
  }

  async function confirm() {
    if (!draft || isSendingRef.current || submitError?.isUncertain) return;
    isSendingRef.current = true;
    setIsSending(true);
    try {
      const response = await api<unknown>(API.transfers, {
        method: 'POST',
        body: toTransferRequest(draft),
        expectedStatus: 201,
      });
      const data = parseTransferResponse(response);
      if (!isMountedRef.current) return;
      setResult(data);
      setStep('done');
    } catch (error) {
      if (!isMountedRef.current) return;
      if (isSignedOut(error)) {
        setIsSignedOutNow(true);
        return;
      }
      // Back to the form with every value kept, and the server's own message on top.
      setSubmitError({ message: errorMessage(error), isUncertain: isUncertain(error) });
      setDraft(null);
      setStep('details');
    } finally {
      isSendingRef.current = false;
      if (isMountedRef.current) setIsSending(false);
    }
    moveFocusAfterRender();
    // Whatever happened, show the server's balances and daily usage now.
    loadAccounts();
  }

  function startNewTransfer() {
    setValues({ ...EMPTY_FORM, fromAccountId: values.fromAccountId });
    setErrors({});
    setDraft(null);
    setResult(null);
    setSubmitError(null);
    setStep('details');
    moveFocusAfterRender();
  }

  function renderStep() {
    if (accounts.status === 'loading') {
      return (
        <p className="transfer__status" role="status">
          Loading your accounts…
        </p>
      );
    }
    if (accounts.status === 'error') {
      return (
        <div className="transfer__alert" role="alert">
          <p className="transfer__alert-text">{accounts.message}</p>
          <button
            type="button"
            className="transfer__button"
            onClick={() => {
              setAccounts({ status: 'loading' });
              loadAccounts();
            }}
          >
            Try again
          </button>
        </div>
      );
    }
    if (!account) {
      return <p className="transfer__status">You have no accounts to send money from.</p>;
    }
    if (step === 'done' && draft && result) {
      return (
        <DoneStep
          draft={draft}
          result={result}
          headingRef={(element) => {
            focusRef.current = element;
          }}
          onNewTransfer={startNewTransfer}
        />
      );
    }
    if (step === 'review' && draft) {
      return (
        <ReviewStep
          draft={draft}
          payeeName={payeeName}
          isSending={isSending}
          headingRef={(element) => {
            focusRef.current = element;
          }}
          onConfirm={confirm}
          onEdit={edit}
        />
      );
    }
    return (
      <DetailsForm
        accounts={accountList}
        account={account}
        values={values}
        errors={errors}
        payeeName={payeeName}
        submitError={submitError}
        alertRef={(element) => {
          focusRef.current = element;
        }}
        onAccountChange={(accountId) =>
          setValues((current) => ({ ...current, fromAccountId: accountId }))
        }
        onChange={changeField}
        onReview={review}
      />
    );
  }

  return (
    <main className="transfer">
      <header className="transfer__header">
        <h1 className="transfer__title">Transfer money</h1>
        <p className="transfer__subtitle">Send to a saved payee or any Bastion account number.</p>
      </header>

      <div className="transfer__columns">
        <section className="transfer__card" aria-label="Transfer">
          <TransferSteps current={step} />
          {isOutdated && (
            <div className="transfer__outdated" role="status">
              <p className="transfer__outdated-text">
                We could not refresh your accounts. The balances and daily limit shown may be out of
                date.
              </p>
              {/* Only reloads GET /api/accounts; a transfer is only ever sent by Confirm. */}
              <button
                type="button"
                className="transfer__button"
                onClick={loadAccounts}
                disabled={isRefreshing}
              >
                {isRefreshing ? 'Refreshing…' : 'Refresh balances'}
              </button>
            </div>
          )}
          {renderStep()}
        </section>

        <div className="transfer__side">
          <section className="transfer__card" aria-labelledby="saved-payees-title">
            <h2 id="saved-payees-title" className="transfer__card-title">
              Saved payees
            </h2>
            {payees.status === 'loading' && (
              <p className="transfer__status" role="status">
                Loading…
              </p>
            )}
            {payees.status === 'error' && (
              <p className="transfer__error" role="alert">
                {payees.message}
              </p>
            )}
            {payees.status === 'ready' && (
              <SavedPayees
                payees={payeeList}
                selectedAccountNumber={destination}
                disabled={step !== 'details' || !account}
                onSelect={selectPayee}
              />
            )}
          </section>

          {limitAccount && <DailyLimitCard account={limitAccount} isOutdated={isOutdated} />}
        </div>
      </div>
    </main>
  );
}
