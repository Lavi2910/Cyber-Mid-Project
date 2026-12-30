INSERT INTO savings (account_id, name, plan, maturity_date)
SELECT id, 'Savings', 'flexible', NULL
FROM accounts
WHERE account_number = '099-100388'
ON CONFLICT (account_id) DO NOTHING;
