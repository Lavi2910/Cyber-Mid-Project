import type { TransferResult } from './transfer-types.ts';

const TRANSFER_REF_PATTERN =
  /^TX-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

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
