import { db } from '../../lib/db.ts';

type Payee = {
  id: number;
  name: string;
  accountNumber: string;
};

export async function listPayees(userId: number): Promise<Payee[]> {
  const result = await db.query<Payee>(
    `SELECT id, name, account_number AS "accountNumber"
     FROM payees
     WHERE user_id = $1
     ORDER BY id`,
    [userId],
  );
  return result.rows;
}
