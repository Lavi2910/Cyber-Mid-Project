import type { Request, Response } from 'express';
import {
  DEFAULT_TRANSFER_DESCRIPTION,
  MAX_ACCOUNT_ID,
  TRANSFER_DESCRIPTION_MAX_LENGTH,
} from '../../constants.ts';
import { authenticatedUser } from '../../lib/auth.ts';
import * as transfersService from './transfers-service.ts';
import type { TransferInput, TransferRejection } from './transfers-service.ts';

// A 3-digit bank code, a hyphen and 6 digits, e.g. 099-100245.
const ACCOUNT_NUMBER = /^\d{3}-\d{6}$/;
// Control characters and broken UTF-16 halves are never valid in a description.
const INVALID_DESCRIPTION_CHARACTERS = /[\p{Cc}\p{Cs}]/u;

// The status and message for each reason the service can refuse a transfer.
const REJECTIONS: Record<TransferRejection, { status: number; error: string }> = {
  sourceNotFound: { status: 404, error: 'Account not found' },
  invalidSourceType: { status: 400, error: 'Invalid source account type' },
  invalidDestinationType: { status: 400, error: 'Invalid destination account type' },
  sameAccount: { status: 400, error: 'Cannot transfer to the same account' },
  destinationNotFound: { status: 400, error: 'Account not found' },
  insufficientFunds: { status: 400, error: 'Insufficient funds' },
  dailyLimitExceeded: { status: 400, error: 'Daily limit exceeded' },
};

// Checks the body field by field. Returns the clean input, or the error message for the
// first field that is wrong. Only JSON numbers count as numbers: "100" is rejected.
function readTransfer(body: unknown): TransferInput | string {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    return 'Invalid transfer';
  }
  const { fromAccountId, toAccountNumber, amountCents, description } = body as Record<
    string,
    unknown
  >;

  if (
    !Number.isSafeInteger(fromAccountId) ||
    (fromAccountId as number) < 1 ||
    (fromAccountId as number) > MAX_ACCOUNT_ID
  ) {
    return 'Invalid source account';
  }
  if (typeof toAccountNumber !== 'string' || !ACCOUNT_NUMBER.test(toAccountNumber.trim())) {
    return 'Invalid account number';
  }
  if (!Number.isSafeInteger(amountCents) || (amountCents as number) < 1) {
    return 'Amount must be a positive whole number of cents';
  }

  // Missing means the default. An explicit null is not a string, so it is rejected.
  const text = description === undefined ? '' : description;
  if (
    typeof text !== 'string' ||
    INVALID_DESCRIPTION_CHARACTERS.test(text) ||
    [...text.trim()].length > TRANSFER_DESCRIPTION_MAX_LENGTH
  ) {
    return 'Invalid description';
  }

  return {
    fromAccountId: fromAccountId as number,
    toAccountNumber: toAccountNumber.trim(),
    amountCents: amountCents as number,
    description: text.trim() || DEFAULT_TRANSFER_DESCRIPTION,
  };
}

export async function create(req: Request, res: Response): Promise<void> {
  const input = readTransfer(req.body);
  if (typeof input === 'string') {
    res.status(400).json({ error: input });
    return;
  }

  // The owner is the signed-in user, never a value from the request.
  const outcome = await transfersService.createTransfer(authenticatedUser(req).id, input);
  if (typeof outcome === 'string') {
    const { status, error } = REJECTIONS[outcome];
    res.status(status).json({ error });
    return;
  }
  res.status(201).json({ data: outcome });
}
