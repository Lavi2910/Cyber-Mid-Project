import { DatePicker } from '../../components/DatePicker/DatePicker.tsx';
import { useState } from 'react';
import type { FormEvent } from 'react';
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

  function clear() {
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
      {(['from', 'to'] as const).map((field) => (
        <DatePicker
          key={field}
          label={field === 'from' ? 'From' : 'To'}
          minimum={MIN_TRANSACTION_DATE}
          maximum={MAX_TRANSACTION_DATE}
          value={draft[field]}
          errorId={dateErrorId}
          onChange={(date) => {
            setDraft({ ...draft, [field]: date });
            setDateError(false);
          }}
        />
      ))}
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
