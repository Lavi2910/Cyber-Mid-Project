-- Require a timestamp for every transaction.
ALTER TABLE transactions
    ALTER COLUMN created_at SET NOT NULL;
