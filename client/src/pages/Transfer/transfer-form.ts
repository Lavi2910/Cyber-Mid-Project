// The Transfer page's form rules, kept free of React so they can be checked on their own.
// The server checks everything again (specs/transfers-api.md); these only give early messages.
import {
  ACCOUNT_TYPE_LABELS,
  BANK_CODE,
  TRANSFER_DESCRIPTION_MAX_LENGTH,
} from '../../constants.ts';
import type { TransferAccount } from './transfer-types.ts';

// What the user typed, exactly as typed.
export type FormValues = {
  fromAccountId: number | null;
  toAccountNumber: string;
  amount: string;
  description: string;
};

export type FieldErrors = Partial<Record<'toAccountNumber' | 'amount' | 'description', string>>;

// The checked values, frozen when the user clicks "Review transfer". The review screen and
// the request body are both built from this one object, so they can never differ.
export type TransferDraft = {
  account: TransferAccount;
  toAccountNumber: string;
  amountCents: number;
  description: string;
};

export type TransferRequest = {
  fromAccountId: number;
  toAccountNumber: string;
  amountCents: number;
  description: string;
};

type Result<T> = { ok: true; value: T } | { ok: false; error: string };

const FULL_ACCOUNT_NUMBER = /^\d{3}-\d{6}$/;
const BASTION_SHORT_NUMBER = /^\d{6}$/;
// Whole dollars, then optionally a point and 1 or 2 cents digits. No signs, commas or exponents.
const AMOUNT = /^(\d+)(?:\.(\d{1,2}))?$/;
// The same characters the server refuses: control characters and broken UTF-16 halves.
const INVALID_DESCRIPTION_CHARACTERS = /[\p{Cc}\p{Cs}]/u;
const CENTS_PER_DOLLAR = 100n;

export const EMPTY_FORM: FormValues = {
  fromAccountId: null,
  toAccountNumber: '',
  amount: '',
  description: '',
};

// "099-100317" stays as it is; "100317" (6 digits) means a Bastion account: "099-100317".
// Returns null when the text is not an account number.
export function normalizeAccountNumber(input: string): string | null {
  const value = input.trim();
  if (BASTION_SHORT_NUMBER.test(value)) return `${BANK_CODE}-${value}`;
  if (FULL_ACCOUNT_NUMBER.test(value)) return value;
  return null;
}

// "Current account ·· 0245", as on the Dashboard cards.
export function accountLabel(account: TransferAccount): string {
  return `${ACCOUNT_TYPE_LABELS[account.type] ?? account.type} ·· ${account.numberLast4}`;
}

export function isBastionAccount(accountNumber: string): boolean {
  return accountNumber.startsWith(`${BANK_CODE}-`);
}

// Turns "250.5" into 25050 cents with integer math on the digits, so no float can round it.
export function parseAmountCents(input: string): Result<number> {
  const value = input.trim();
  if (value === '') return { ok: false, error: 'Enter an amount.' };
  const match = AMOUNT.exec(value);
  if (!match) return { ok: false, error: 'Enter an amount like 250 or 250.50.' };

  const cents = BigInt(match[1]) * CENTS_PER_DOLLAR + BigInt((match[2] ?? '').padEnd(2, '0'));
  if (cents === 0n) return { ok: false, error: 'The amount must be more than $0.00.' };
  if (cents > BigInt(Number.MAX_SAFE_INTEGER)) {
    return { ok: false, error: 'The amount is too large.' };
  }
  return { ok: true, value: Number(cents) };
}

// Counted like the server: after trimming, by Unicode code points, not UTF-16 units.
export function descriptionLength(input: string): number {
  return [...input.trim()].length;
}

// Returns the trimmed reference, or why it cannot be sent. Empty is fine: the server stores
// "Transfer" for it.
export function checkDescription(input: string): Result<string> {
  if (INVALID_DESCRIPTION_CHARACTERS.test(input)) {
    return { ok: false, error: 'The reference cannot contain control characters.' };
  }
  if (descriptionLength(input) > TRANSFER_DESCRIPTION_MAX_LENGTH) {
    return {
      ok: false,
      error: `The reference can be at most ${TRANSFER_DESCRIPTION_MAX_LENGTH} characters.`,
    };
  }
  return { ok: true, value: input.trim() };
}

// Checks every field. Returns the frozen draft, or one message per wrong field.
export function validateTransfer(
  values: FormValues,
  account: TransferAccount,
): { draft: TransferDraft } | { errors: FieldErrors } {
  const errors: FieldErrors = {};
  const toAccountNumber = normalizeAccountNumber(values.toAccountNumber);
  if (toAccountNumber === null) {
    errors.toAccountNumber = 'Enter 6 digits or a full account number like 099-100317.';
  }
  const amount = parseAmountCents(values.amount);
  if (!amount.ok) errors.amount = amount.error;
  const description = checkDescription(values.description);
  if (!description.ok) errors.description = description.error;

  if (toAccountNumber === null || !amount.ok || !description.ok) return { errors };
  return {
    draft: {
      account,
      toAccountNumber,
      amountCents: amount.value,
      description: description.value,
    },
  };
}

// The POST /api/transfers body: exactly the four fields of the CMP-11 contract.
export function toTransferRequest(draft: TransferDraft): TransferRequest {
  return {
    fromAccountId: draft.account.id,
    toAccountNumber: draft.toAccountNumber,
    amountCents: draft.amountCents,
    description: draft.description,
  };
}

// The daily limit card's numbers. Safe for a 0 limit and for usage above the limit.
export function dailyLimitSummary(account: TransferAccount) {
  const leftCents = Math.max(0, account.dailyLimitCents - account.dailyUsedCents);
  const usedPercent =
    account.dailyLimitCents <= 0
      ? 0
      : Math.min(100, Math.max(0, (account.dailyUsedCents * 100) / account.dailyLimitCents));
  return { leftCents, usedPercent };
}
