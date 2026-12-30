import type { Request, Response } from 'express';
import { MAX_ACCOUNT_ID, SAVINGS_NAME_MAX_CODE_POINTS } from '../../constants.ts';
import { authenticatedUser } from '../../lib/auth.ts';
import { parsePositiveId } from '../../lib/validate.ts';
import * as savingsService from './savings-service.ts';
import type { SavingsPlan, SavingsRejection } from './savings-service.ts';

const INVALID_NAME = /[\p{Cc}\p{Cs}\u2028\u2029]/u;
const DATE = /^(?!0000)([0-9]{4})-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$/;

function fields(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function accountId(value: unknown): number | null {
  return Number.isInteger(value) && Number(value) > 0 && Number(value) <= MAX_ACCOUNT_ID
    ? Number(value)
    : null;
}

function cents(value: unknown, allowZero: boolean): number | null {
  return Number.isSafeInteger(value) && Number(value) >= (allowZero ? 0 : 1) ? Number(value) : null;
}

function name(value: unknown): string | null {
  if (typeof value !== 'string' || INVALID_NAME.test(value)) return null;
  const trimmed = value.trim();
  const length = [...trimmed].length;
  return length >= 1 && length <= SAVINGS_NAME_MAX_CODE_POINTS ? trimmed : null;
}

function plan(value: unknown): SavingsPlan | null {
  return value === 'flexible' || value === 'fixed' ? value : null;
}

function date(value: unknown): string | null | false {
  if (value === null) return null;
  if (typeof value !== 'string' || !DATE.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
    ? value
    : false;
}

function tomorrowOrLater(value: string): boolean {
  return value > new Date().toISOString().slice(0, 10);
}

function reject(res: Response, outcome: SavingsRejection): void {
  const responses: Record<SavingsRejection, { status: number; error: string }> = {
    accountNotFound: { status: 404, error: 'Account not found' },
    savingsNotFound: { status: 404, error: 'Savings not found' },
    savingsRedeemed: { status: 409, error: 'Savings is redeemed' },
    depositsNotAllowed: { status: 409, error: 'Savings does not accept deposits' },
    fixedMustRedeemFully: { status: 400, error: 'Fixed savings must be redeemed in full' },
    termsChanged: {
      status: 409,
      error: 'Savings details changed. Review the updated balance and fee before confirming again.',
    },
    invalidRedemption: { status: 400, error: 'Invalid savings redemption' },
    amountExceedsBalance: { status: 400, error: 'Amount exceeds savings balance' },
    insufficientFunds: { status: 400, error: 'Insufficient funds' },
  };
  const response = responses[outcome];
  res.status(response.status).json({ error: response.error });
}

export async function list(req: Request, res: Response): Promise<void> {
  res.json({ data: await savingsService.listSavings(authenticatedUser(req).id) });
}

export async function open(req: Request, res: Response): Promise<void> {
  const body = fields(req.body);
  const fromAccountId = accountId(body?.fromAccountId);
  const savingsName = name(body?.name);
  const savingsPlan = plan(body?.plan);
  const maturityDate = date(body?.maturityDate);
  const initialAmountCents = cents(body?.initialAmountCents, savingsPlan === 'flexible');
  if (
    !body ||
    fromAccountId === null ||
    savingsName === null ||
    savingsPlan === null ||
    maturityDate === false ||
    initialAmountCents === null ||
    (maturityDate !== null && !tomorrowOrLater(maturityDate)) ||
    (savingsPlan === 'fixed' && maturityDate === null) ||
    (savingsPlan === 'flexible' && maturityDate !== null)
  ) {
    res.status(400).json({ error: 'Invalid savings account' });
    return;
  }
  const outcome = await savingsService.openSavings(authenticatedUser(req).id, {
    fromAccountId,
    name: savingsName,
    plan: savingsPlan,
    maturityDate,
    initialAmountCents,
  });
  if (typeof outcome === 'string') return reject(res, outcome);
  res.status(201).json({ data: outcome });
}

export async function deposit(req: Request<{ id: string }>, res: Response): Promise<void> {
  const savingsId = parsePositiveId(req.params.id, MAX_ACCOUNT_ID);
  const body = fields(req.body);
  const fromAccountId = accountId(body?.fromAccountId);
  const amountCents = cents(body?.amountCents, false);
  if (savingsId === null || !body || fromAccountId === null || amountCents === null) {
    res.status(400).json({ error: 'Invalid savings deposit' });
    return;
  }
  const outcome = await savingsService.depositSavings(
    authenticatedUser(req).id,
    savingsId,
    fromAccountId,
    amountCents,
  );
  if (typeof outcome === 'string') return reject(res, outcome);
  res.status(201).json({ data: outcome });
}

export async function redeem(req: Request<{ id: string }>, res: Response): Promise<void> {
  const savingsId = parsePositiveId(req.params.id, MAX_ACCOUNT_ID);
  const body = fields(req.body);
  const toAccountId = accountId(body?.toAccountId);
  const amountCents =
    body && body.amountCents === undefined ? undefined : cents(body?.amountCents, false);
  const expectedPenaltyCents =
    body?.expectedPenaltyCents === undefined ? undefined : cents(body.expectedPenaltyCents, true);
  if (
    expectedPenaltyCents === null ||
    (body?.closeEmpty !== undefined && body.closeEmpty !== true) ||
    savingsId === null ||
    !body ||
    toAccountId === null ||
    amountCents === null
  ) {
    res.status(400).json({ error: 'Invalid savings redemption' });
    return;
  }
  const outcome = await savingsService.redeemSavings(
    authenticatedUser(req).id,
    savingsId,
    toAccountId,
    { amountCents, expectedPenaltyCents, closeEmpty: body.closeEmpty === true },
  );
  if (typeof outcome === 'string') return reject(res, outcome);
  res.status(201).json({ data: outcome });
}
