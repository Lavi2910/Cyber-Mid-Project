// The accounts state of the Transfer page: what each GET /api/accounts answer does to it,
// and which answer is allowed to change it. Kept free of React so it can be tested alone.
import type { TransferAccount } from './transfer-types.ts';

export function transferSourceAccounts(accounts: TransferAccount[]): TransferAccount[] {
  return accounts.filter((account) => account.type === 'current');
}

// isOutdated: the newest reload failed, so the balances and daily usage shown may be old.
export type AccountsState =
  | { status: 'loading' }
  | { status: 'ready'; data: TransferAccount[]; isOutdated: boolean }
  | { status: 'error'; message: string };

export function accountsLoaded(data: TransferAccount[]): AccountsState {
  return { status: 'ready', data, isOutdated: false };
}

// A failed first load shows the error. A failed reload keeps the accounts already shown,
// marked as possibly out of date, so it never hides a transfer's result or warning.
export function accountsLoadFailed(current: AccountsState, message: string): AccountsState {
  return current.status === 'ready'
    ? { ...current, isOutdated: true }
    : { status: 'error', message };
}

export type RequestCounter = {
  start: () => number;
  isLatest: (requestId: number) => boolean;
};

// Numbers the accounts requests. Answers can arrive out of order, so only the newest
// request may change the page: an older answer, success or error, is ignored. A reload
// sent after a transfer is therefore never overwritten by a refresh sent before it.
export function createRequestCounter(): RequestCounter {
  let latest = 0;
  return {
    start: () => {
      latest += 1;
      return latest;
    },
    isLatest: (requestId) => requestId === latest,
  };
}
