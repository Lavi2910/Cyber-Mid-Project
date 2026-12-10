import type { RecentTransaction } from './dashboard-types.ts';

// TEMPORARY (Adi, CMP-10): the design's sample rows, shown only while slice C's
// GET /api/transactions does not exist yet (it answers 404). They are NOT the user's data
// and are always labeled "Sample data". Delete this file once CMP-13 is on main.
export const SAMPLE_ACTIVITY: RecentTransaction[] = [
  {
    id: 1,
    description: 'Salary — Moriah Labs Ltd',
    category: 'Income',
    amountCents: 320000,
    createdAt: '2026-12-02T09:00:00Z',
  },
  {
    id: 2,
    description: 'Rent — transfer to Y. Levi',
    category: 'Housing',
    amountCents: -145000,
    createdAt: '2026-12-01T09:00:00Z',
  },
  {
    id: 3,
    description: 'Corner Market',
    category: 'Groceries',
    amountCents: -8630,
    createdAt: '2026-11-30T09:00:00Z',
  },
  {
    id: 4,
    description: 'City Transit card top-up',
    category: 'Transport',
    amountCents: -4000,
    createdAt: '2026-11-29T09:00:00Z',
  },
  {
    id: 5,
    description: 'Transfer from savings',
    category: 'Internal',
    amountCents: 50000,
    createdAt: '2026-11-28T09:00:00Z',
  },
];
