import { ApiError } from '../../lib/api.ts';

// Only explicit API rejections establish that the operation did not go through.
export function savingsOutcomeUnknown(error: unknown): boolean {
  return !(error instanceof ApiError && [400, 401, 403, 404, 409].includes(error.status));
}

export const EARLY_REDEMPTION_PERCENT = 5;

export type SavingsPlan = 'flexible' | 'fixed';
export type SavingsStatus = 'active' | 'redeemed';

export type SavingsEntry = {
  id: number;
  accountId: number;
  name: string;
  plan: SavingsPlan;
  maturityDate: string | null;
  balanceCents: number;
  penaltyCents: number;
  status: SavingsStatus;
  createdAt: string;
  redeemedAt: string | null;
};

export type CurrentAccount = {
  id: number;
  numberLast4: string;
  balanceCents: number;
};

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function iso(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const parsed = new Date(value);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString() === value;
}

function date(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export function parseSavings(value: unknown): SavingsEntry[] {
  if (!Array.isArray(value)) throw new Error('Invalid savings response');
  return value.map((item) => {
    const entry = record(item);
    if (
      !entry ||
      !Number.isSafeInteger(entry.id) ||
      Number(entry.id) <= 0 ||
      !Number.isSafeInteger(entry.accountId) ||
      Number(entry.accountId) <= 0 ||
      typeof entry.name !== 'string' ||
      (entry.plan !== 'flexible' && entry.plan !== 'fixed') ||
      (entry.maturityDate !== null && !date(entry.maturityDate)) ||
      !Number.isSafeInteger(entry.balanceCents) ||
      Number(entry.balanceCents) < 0 ||
      !validCents(entry.penaltyCents) ||
      entry.penaltyCents > Number(entry.balanceCents) ||
      ((entry.plan === 'flexible' || entry.status === 'redeemed') && entry.penaltyCents !== 0) ||
      (entry.status !== 'active' && entry.status !== 'redeemed') ||
      !iso(entry.createdAt) ||
      (entry.redeemedAt !== null && !iso(entry.redeemedAt))
    ) {
      throw new Error('Invalid savings response');
    }
    return entry as SavingsEntry;
  });
}

export function parseCurrentAccounts(value: unknown): CurrentAccount[] {
  if (!Array.isArray(value)) throw new Error('Invalid accounts response');
  return value.flatMap((item) => {
    const account = record(item);
    if (!account || account.type !== 'current') return [];
    if (
      !Number.isSafeInteger(account.id) ||
      Number(account.id) <= 0 ||
      typeof account.numberLast4 !== 'string' ||
      !Number.isSafeInteger(account.balanceCents)
    ) {
      throw new Error('Invalid accounts response');
    }
    return [
      {
        id: Number(account.id),
        numberLast4: account.numberLast4,
        balanceCents: Number(account.balanceCents),
      },
    ];
  });
}

export function dollarsToCents(value: string, allowZero = false): number | null {
  const trimmed = value.trim();
  if (!/^(?:0|[1-9]\d*)(?:\.\d{1,2})?$/.test(trimmed)) return null;
  const [dollars, fraction = ''] = trimmed.split('.');
  const cents = Number(dollars) * 100 + Number(fraction.padEnd(2, '0'));
  if (!Number.isSafeInteger(cents) || cents < (allowZero ? 0 : 1)) return null;
  return cents;
}

const invalidResult = 'Could not confirm the operation. Check your balances before trying again.';

function reference(value: unknown) {
  return (
    typeof value === 'string' && /^TX-[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(value)
  );
}

export function verifyOpening(
  value: unknown,
  amount: number,
  plan: SavingsPlan,
  name: string,
  maturity: string | null,
) {
  const result = record(value);
  if (!result || (amount === 0 ? result.ref !== null : !reference(result.ref)))
    throw new Error(invalidResult);
  const [entry] = parseSavings([result.savings]);
  if (
    entry.status !== 'active' ||
    entry.redeemedAt !== null ||
    entry.balanceCents !== amount ||
    entry.plan !== plan ||
    entry.name !== name ||
    entry.maturityDate !== maturity
  )
    throw new Error(invalidResult);
}

function validCents(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

export function verifyMovement(
  value: unknown,
  redemption?: { amount: number; plan: SavingsPlan; penaltyCents: number },
) {
  const data = record(value);
  if (
    !data ||
    !validCents(data.currentBalanceCents) ||
    !validCents(data.savingsBalanceCents) ||
    (redemption?.amount === 0 ? data.ref !== null : !reference(data.ref))
  )
    throw new Error(invalidResult);
  if (!redemption) return;
  const { amount, plan } = redemption;
  if (
    data.redeemedCents !== amount ||
    !validCents(data.penaltyCents) ||
    !validCents(data.creditedCents) ||
    data.creditedCents !== amount - data.penaltyCents ||
    data.penaltyCents !== redemption.penaltyCents ||
    (plan === 'fixed' && data.savingsBalanceCents !== 0) ||
    data.status !== (data.savingsBalanceCents === 0 ? 'redeemed' : 'active')
  )
    throw new Error(invalidResult);
}
