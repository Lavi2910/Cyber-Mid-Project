// Display formatting shared by several pages.

const dollarFormat = new Intl.NumberFormat('en-US');
const CENTS_PER_DOLLAR = 100n;

// Formats whole cents as US dollars: 481220 → "$4,812.20", -63045 → "−$630.45".
// showPlus adds "+" to positive amounts: 320000 → "+$3,200.00".
export function formatUsd(cents: number, showPlus = false): string {
  const sign = cents < 0 ? '−' : showPlus && cents > 0 ? '+' : '';
  // Integer math on BigInt keeps the last cent exact; dividing a float could round it.
  const absoluteCents = BigInt(Math.abs(cents));
  const dollars = dollarFormat.format(absoluteCents / CENTS_PER_DOLLAR);
  const fraction = String(absoluteCents % CENTS_PER_DOLLAR).padStart(2, '0');
  return `${sign}$${dollars}.${fraction}`;
}
