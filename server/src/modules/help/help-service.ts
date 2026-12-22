import { db } from '../../lib/db.ts';

type HelpArticle = {
  id: number;
  title: string;
  body: string;
};

// ILIKE treats % and _ as wildcards. Escaping them (and the escape character \ itself)
// makes the search match the user's text exactly as typed.
function escapeLikePattern(text: string): string {
  return text.replace(/[\\%_]/g, '\\$&');
}

// An empty search returns every article. Otherwise ILIKE finds the text anywhere in the
// title or body, ignoring case. The text is sent as $1, never joined into the SQL.
export async function searchArticles(search: string): Promise<HelpArticle[]> {
  if (search === '') {
    const result = await db.query<HelpArticle>(
      'SELECT id, title, body FROM help_articles ORDER BY id',
    );
    return result.rows;
  }
  const result = await db.query<HelpArticle>(
    `SELECT id, title, body
     FROM help_articles
     WHERE title ILIKE $1 OR body ILIKE $1
     ORDER BY id`,
    [`%${escapeLikePattern(search)}%`],
  );
  return result.rows;
}
