import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { API } from '../../constants.ts';
import { api } from '../../lib/api.ts';
import type { HelpArticle } from '../../types.ts';

type ResultsState =
  | { status: 'loading' }
  | { status: 'ready'; articles: HelpArticle[] }
  | { status: 'error'; message: string };

// Help centre search box and results. An empty search lists every article.
export function HelpSearch() {
  const [text, setText] = useState('');
  // The text of the last submitted search. Changing it runs the request below.
  const [searchedFor, setSearchedFor] = useState('');
  const [results, setResults] = useState<ResultsState>({ status: 'loading' });

  useEffect(() => {
    // Ignore an answer that arrives after a newer search started.
    let isCurrent = true;
    setResults({ status: 'loading' });

    api<HelpArticle[]>(`${API.help}?q=${encodeURIComponent(searchedFor)}`)
      .then((articles) => isCurrent && setResults({ status: 'ready', articles }))
      .catch((error: unknown) => {
        if (!isCurrent) return;
        const message = error instanceof Error ? error.message : String(error);
        setResults({ status: 'error', message });
      });

    return () => {
      isCurrent = false;
    };
  }, [searchedFor]);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSearchedFor(text.trim());
  }

  return (
    <div className="help-search">
      <form role="search" className="help-search__form" onSubmit={handleSubmit}>
        <label htmlFor="help-query" className="help-search__label">
          Search help articles
        </label>
        <input
          id="help-query"
          type="search"
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder="Search articles"
        />
        <button type="submit" className="public-layout__button public-layout__button--primary">
          Search
        </button>
      </form>

      {searchedFor && (
        <p className="help-search__summary">
          Showing results for: <strong>{searchedFor}</strong>
        </p>
      )}

      {results.status === 'loading' && <p>Loading…</p>}
      {results.status === 'error' && <p className="help-search__error">{results.message}</p>}
      {results.status === 'ready' && results.articles.length === 0 && (
        <p>No articles match "{searchedFor}".</p>
      )}
      {results.status === 'ready' && results.articles.length > 0 && (
        <div className="help-search__results">
          {results.articles.map((article) => (
            // <details> opens and closes the body on click, with no extra state.
            <details key={article.id} className="help-search__article">
              <summary>{article.title}</summary>
              <p>{article.body}</p>
            </details>
          ))}
        </div>
      )}
    </div>
  );
}
