import { STATEMENT_MONTH } from '../../constants.ts';
import { db } from '../../lib/db.ts';
import { readStatementFile } from './statement-file.ts';

type Statement = { id: number; accountId: number; month: string };

export async function listStatements(userId: number): Promise<Statement[]> {
  const { rows } = await db.query<Statement>(
    `SELECT s.id, s.account_id AS "accountId", to_char(s.month, 'YYYY-MM-DD AD') AS month
     FROM statements AS s JOIN accounts AS a ON a.id = s.account_id
     WHERE a.user_id = $1
     ORDER BY s.month DESC, s.id DESC`,
    [userId],
  );
  return rows.map(({ id, accountId, month }) => ({ id, accountId, month: publicMonth(month) }));
}

export async function getStatementPdf(userId: number, id: number) {
  const { rows } = await db.query<{ month: string; file_path: string }>(
    `SELECT to_char(s.month, 'YYYY-MM-DD AD') AS month, s.file_path
     FROM statements AS s JOIN accounts AS a ON a.id = s.account_id
     WHERE a.user_id = $1 AND s.id = $2`,
    [userId, id],
  );
  const statement = rows[0];
  if (!statement) return null;

  const month = publicMonth(statement.month);
  const bytes = await readStatementFile(statement.file_path);
  if (!bytes) return null;

  return { bytes, filename: `statement-${month.slice(0, 7)}-${id}.pdf` };
}

function publicMonth(month: string): string {
  // SQL includes the era so a BC date cannot silently appear as a modern date.
  if (!STATEMENT_MONTH.test(month)) throw new Error('Invalid stored statement month');
  return month.slice(0, 10);
}
