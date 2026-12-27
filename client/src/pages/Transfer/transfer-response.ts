import type { TransferResult } from './transfer-types.ts';

const TRANSFER_REF_PATTERN = /^TX-(?!000000)[0-9]{6}$/;

export function parseTransferResponse(data: unknown): TransferResult {
  if (
    data === null ||
    typeof data !== 'object' ||
    Array.isArray(data) ||
    !('ref' in data) ||
    !('balanceAfterCents' in data)
  ) {
    throw new Error('Invalid transfer response');
  }

  const { ref, balanceAfterCents } = data;

  if (
    typeof ref !== 'string' ||
    !TRANSFER_REF_PATTERN.test(ref) ||
    typeof balanceAfterCents !== 'number' ||
    !Number.isSafeInteger(balanceAfterCents) ||
    balanceAfterCents < 0
  ) {
    throw new Error('Invalid transfer response');
  }

  return { ref, balanceAfterCents };
}
