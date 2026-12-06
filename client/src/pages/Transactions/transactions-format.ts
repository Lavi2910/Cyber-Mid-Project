const dateFormat = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});
const dollarFormat = new Intl.NumberFormat('en-US');
const CENTS_PER_DOLLAR = 100n;

export function formatDate(createdAt: string): string {
  return dateFormat.format(new Date(createdAt));
}

export function formatUsd(cents: number, showPlus = false): string {
  const sign = cents < 0 ? '−' : showPlus && cents > 0 ? '+' : '';
  // Split safe integer cents before any division to keep the last cent exact.
  const absoluteCents = BigInt(Math.abs(cents));
  const dollars = dollarFormat.format(absoluteCents / CENTS_PER_DOLLAR);
  const fraction = String(absoluteCents % CENTS_PER_DOLLAR).padStart(2, '0');
  return `${sign}$${dollars}.${fraction}`;
}
