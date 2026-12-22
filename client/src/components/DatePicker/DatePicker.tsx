import { useId, useRef, useState } from 'react';

import './date-picker.css';
const dateLabel = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeZone: 'UTC' });
const monthLabel = new Intl.DateTimeFormat('en-US', { month: 'long', timeZone: 'UTC' });
const weekdays = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

function monthStart(date: Date, offset = 0) {
  const start = new Date(date);
  start.setUTCMonth(date.getUTCMonth() + offset, 1);
  return start;
}

type Props = {
  label: string;
  maximum?: string;
  errorId?: string;
  required?: boolean;
  value: string;
  minimum: string;
  onChange: (date: string) => void;
};

export function DatePicker({
  label,
  value,
  minimum,
  maximum = '9999-12-31',
  required = false,
  errorId,
  onChange,
}: Props) {
  const id = useId();
  const today = new Date().toISOString().slice(0, 10);
  const shortcut = required ? minimum : today;
  const lastMonth = monthStart(new Date(maximum));
  const dialog = useRef<HTMLDialogElement>(null);
  const firstMonth = monthStart(new Date(minimum));
  const [month, setMonth] = useState(firstMonth);
  const year = month.getUTCFullYear();
  const startYear = Math.max(firstMonth.getUTCFullYear(), year - 10);
  const next = monthStart(month, 1);
  const days = new Date(next.getTime() - 1).getUTCDate();

  function open() {
    setMonth(monthStart(new Date(value || shortcut)));
    dialog.current?.showModal();
  }

  return (
    <div className="date-picker">
      <span id={id}>
        {label}
        {required && ' (required)'}
      </span>
      <button
        type="button"
        className="date-trigger"
        aria-invalid={Boolean(errorId)}
        aria-describedby={errorId}
        aria-haspopup="dialog"
        aria-labelledby={`${id} ${id}-value`}
        onClick={open}
      >
        <span id={`${id}-value`}>
          {value ? dateLabel.format(new Date(value)) : 'Choose a date'}
        </span>
        <svg
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          aria-hidden="true"
        >
          <rect x="3" y="5" width="18" height="16" rx="3" />
          <path d="M7 3v4m10-4v4M3 10h18M8 15h2m4 0h2" />
        </svg>
      </button>
      <dialog className="date-dialog" ref={dialog} aria-labelledby={`${id}-title`}>
        <h2 id={`${id}-title`}>{label}</h2>
        <div className="month-controls">
          <button
            type="button"
            aria-label="Previous month"
            disabled={month <= firstMonth}
            onClick={() => setMonth(monthStart(month, -1))}
          >
            ‹
          </button>
          <strong aria-live="polite">{monthLabel.format(month)}</strong>
          <select
            aria-label="Year"
            value={year}
            onChange={(event) => {
              const target = new Date(month);
              target.setUTCFullYear(Number(event.target.value));
              setMonth(target < firstMonth ? firstMonth : target);
            }}
          >
            {Array.from(
              { length: Math.min(31, lastMonth.getUTCFullYear() + 1 - startYear) },
              (_, i) => startYear + i,
            ).map((y) => (
              <option key={y}>{y}</option>
            ))}
          </select>
          <button
            type="button"
            aria-label="Next month"
            disabled={month >= lastMonth}
            onClick={() => setMonth(next)}
          >
            ›
          </button>
        </div>
        <div className="month-days">
          {weekdays.map((day) => (
            <span key={day}>{day}</span>
          ))}
          {Array.from({ length: days }, (_, i) => {
            const date = new Date(month);
            date.setUTCDate(i + 1);
            const iso = date.toISOString().slice(0, 10);
            return (
              <button
                key={iso}
                type="button"
                style={i === 0 ? { gridColumnStart: month.getUTCDay() + 1 } : undefined}
                aria-label={dateLabel.format(date)}
                aria-pressed={iso === value}
                disabled={iso < minimum || iso > maximum}
                onClick={() => {
                  onChange(iso);
                  dialog.current?.close();
                }}
              >
                {i + 1}
              </button>
            );
          })}
        </div>
        <div className="calendar-footer">
          <button type="button" onClick={() => dialog.current?.close()}>
            Cancel
          </button>
          {!required && value && (
            <button
              type="button"
              onClick={() => {
                onChange('');
                dialog.current?.close();
              }}
            >
              Clear
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              onChange(shortcut);
              dialog.current?.close();
            }}
          >
            {required ? 'Tomorrow' : 'Today'}
          </button>
        </div>
      </dialog>
    </div>
  );
}
