import { useState } from 'react';
import type { FormEvent, MouseEvent } from 'react';
import { MAX_TRANSACTION_DATE, MIN_TRANSACTION_DATE } from '../../constants.ts';
import type { TransactionFilters as FilterValues } from './transactions-types.ts';

export const EMPTY_FILTERS: FilterValues = { q: '', from: '', to: '', type: '' };

type Props = {
  onApply: (filters: FilterValues) => void;
};

export function TransactionFilters({ onApply }: Props) {
  const [draft, setDraft] = useState(EMPTY_FILTERS);
  const [dateError, setDateError] = useState(false);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const reversed = Boolean(draft.from && draft.to && draft.from > draft.to);
    setDateError(reversed);
    if (!reversed) onApply({ ...draft, q: draft.q.trim() });
  }

  function clear(event: MouseEvent<HTMLButtonElement>) {
    // An incomplete native date can still show segments when its value is empty.
    event.currentTarget.form?.reset();
    setDraft(EMPTY_FILTERS);
    setDateError(false);
    onApply(EMPTY_FILTERS);
  }

  const dateErrorId = dateError ? 'transaction-date-error' : undefined;

  return (
    <form
      className="transactions-card transactions-filters"
      role="search"
      aria-label="Filter transactions"
      onSubmit={submit}
    >
      <label className="transactions-search">
        Search description
        <input
          type="search"
          name="q"
          value={draft.q}
          onChange={(event) => setDraft({ ...draft, q: event.target.value })}
        />
      </label>
      <label>
        From
        <input
          type="date"
          name="from"
          min={MIN_TRANSACTION_DATE}
          max={MAX_TRANSACTION_DATE}
          value={draft.from}
          aria-invalid={dateError}
          aria-describedby={dateErrorId}
          onChange={(event) => {
            setDraft({ ...draft, from: event.target.value });
            setDateError(false);
          }}
        />
      </label>
      <label>
        To
        <input
          type="date"
          name="to"
          min={MIN_TRANSACTION_DATE}
          max={MAX_TRANSACTION_DATE}
          value={draft.to}
          aria-invalid={dateError}
          aria-describedby={dateErrorId}
          onChange={(event) => {
            setDraft({ ...draft, to: event.target.value });
            setDateError(false);
          }}
        />
      </label>
      <label>
        Type
        <span className="transactions-type-select">
          <select
            name="type"
            value={draft.type}
            onChange={(event) => {
              const { value } = event.target;
              setDraft({ ...draft, type: value === 'in' || value === 'out' ? value : '' });
            }}
          >
            <option value="">All</option>
            <option value="in">Money in</option>
            <option value="out">Money out</option>
          </select>
        </span>
      </label>
      <div className="transactions-filter-actions">
        <button className="transactions-submit" type="submit">
          Filter
        </button>
        <button type="button" onClick={clear}>
          Clear
        </button>
      </div>
      {dateError && (
        <p className="transactions-error" id={dateErrorId} role="alert">
          The From date must be on or before the To date.
        </p>
      )}
    </form>
  );
}
