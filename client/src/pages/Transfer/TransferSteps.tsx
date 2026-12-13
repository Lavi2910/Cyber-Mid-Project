import type { Step } from './transfer-types.ts';

const STEPS: { step: Step; label: string }[] = [
  { step: 'details', label: 'Details' },
  { step: 'review', label: 'Review' },
  { step: 'done', label: 'Done' },
];

// "1 Details · 2 Review · 3 Done" pills; the current one is filled.
export function TransferSteps({ current }: { current: Step }) {
  return (
    <ol className="transfer__steps" aria-label="Transfer steps">
      {STEPS.map(({ step, label }, index) => (
        <li
          key={step}
          className={`transfer__step${step === current ? ' transfer__step--current' : ''}`}
          aria-current={step === current ? 'step' : undefined}
        >
          {index + 1} {label}
        </li>
      ))}
    </ol>
  );
}
