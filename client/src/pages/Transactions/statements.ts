import { MAX_POSTGRES_INTEGER } from '../../constants.ts';

export type Statement = { id: number; accountId: number; month: string };

const STATEMENT_MONTH = /^(?!0000)[0-9]{4}-(?:0[1-9]|1[0-2])-01$/;
const monthFormat = new Intl.DateTimeFormat('en', {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});

function isPositiveId(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value > 0 &&
    value <= MAX_POSTGRES_INTEGER
  );
}

function isStatement(value: unknown): value is Statement {
  return (
    typeof value === 'object' &&
    value !== null &&
    'id' in value &&
    isPositiveId(value.id) &&
    'accountId' in value &&
    isPositiveId(value.accountId) &&
    'month' in value &&
    typeof value.month === 'string' &&
    value.month.length === 10 &&
    STATEMENT_MONTH.test(value.month)
  );
}

export function parseStatements(value: unknown): Statement[] {
  if (!Array.isArray(value)) throw new Error('Invalid statements response.');

  const ids = new Set<number>();
  return Array.from(value as unknown[], (row) => {
    if (!isStatement(row) || ids.has(row.id)) throw new Error('Invalid statements response.');
    const { id, accountId, month } = row;
    ids.add(id);
    return { id, accountId, month };
  });
}

export function statementsForAccount(value: unknown, accountId: number): Statement[] {
  return parseStatements(value).filter((statement) => statement.accountId === accountId);
}

export function formatStatementMonth(month: string): string {
  return monthFormat.format(new Date(month));
}

export function statementFilename({ month, id }: Statement): string {
  return `statement-${month.slice(0, 7)}-${id}.pdf`;
}
