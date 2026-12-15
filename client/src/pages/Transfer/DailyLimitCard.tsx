import { formatUsd } from '../../lib/format.ts';
import type { TransferAccount } from './transfer-types.ts';
import { dailyLimitSummary } from './transfer-form.ts';

type DailyLimitCardProps = {
  account: TransferAccount;
  // True when the last reload of the accounts failed and these values may be old.
  isOutdated: boolean;
};

// The selected account's daily limit, from GET /api/accounts (dailyLimitCents, dailyUsedCents).
export function DailyLimitCard({ account, isOutdated }: DailyLimitCardProps) {
  const { leftCents, usedPercent } = dailyLimitSummary(account);

  return (
    <section className="transfer__limit" aria-labelledby="daily-limit-title">
      <h2 id="daily-limit-title" className="transfer__limit-title">
        Daily limit
      </h2>
      {account.dailyLimitCents <= 0 ? (
        <p className="transfer__limit-text">
          This account cannot send money (daily limit {formatUsd(account.dailyLimitCents)}).
        </p>
      ) : (
        <p className="transfer__limit-text">
          You can send up to {formatUsd(account.dailyLimitCents)} per day.{' '}
          {formatUsd(account.dailyUsedCents)} used today.
        </p>
      )}
      {/* Decorative: the sentences around it say the same in words. */}
      <div className="transfer__limit-bar" aria-hidden="true">
        <div className="transfer__limit-fill" style={{ width: `${usedPercent}%` }} />
      </div>
      <p className="transfer__limit-left">{formatUsd(leftCents)} left today.</p>
      {isOutdated && <p className="transfer__limit-outdated">These amounts may be out of date.</p>}
    </section>
  );
}
