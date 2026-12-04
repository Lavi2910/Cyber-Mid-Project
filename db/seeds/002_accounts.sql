-- Demo bank accounts.
INSERT INTO accounts (
    user_id,
    type,
    account_number,
    number_last4,
    balance_cents,
    daily_limit_cents
)
VALUES
    (100245, 'current', '099-100245', '0245', 481220, 500000),
    (100245, 'savings', '099-100388', '0388', 1240000, 500000),
    (100245, 'credit_card', '099-104821', '4821', -63045, 500000),
    (100317, 'current', '099-100317', '0317', 894000, 500000),
    (100512, 'current', '099-100512', '0512', 230560, 500000),
    (100688, 'current', '099-100688', '0688', 61500, 500000);

-- Dana's saved payees.
INSERT INTO payees (
    user_id,
    name,
    account_number
)
VALUES
    (100245, 'Yoav Levi', '099-100317'),
    (100245, 'Maya Cohen', '099-100512'),
    (100245, 'City Electric Co.', '010-109001');

-- Demo transaction history for Dana's current account.
INSERT INTO transactions (
    account_id,
    ref,
    description,
    category,
    amount_cents,
    balance_after_cents,
    created_at
)
SELECT
    accounts.id,
    demo.ref,
    demo.description,
    demo.category,
    demo.amount_cents,
    demo.balance_after_cents,
    demo.created_at::TIMESTAMPTZ
FROM accounts
CROSS JOIN (
    VALUES
        ('TX-884102', 'Salary — Moriah Labs Ltd', 'Income',
         320000, 481220, '2026-12-02T09:00:00Z'),

        ('TX-884077', 'Rent — transfer to Y. Levi', 'Housing',
         -145000, 161220, '2026-12-01T09:00:00Z'),

        ('TX-883950', 'Corner Market', 'Groceries',
         -8630, 306220, '2026-11-30T09:00:00Z'),

        ('TX-883911', 'City Transit card top-up', 'Transport',
         -4000, 314850, '2026-11-29T09:00:00Z'),

        ('TX-883870', 'Transfer from savings', 'Internal',
         50000, 318850, '2026-11-28T09:00:00Z'),

        ('TX-883702', 'City Electric Co.', 'Utilities',
         -11275, 268850, '2026-11-26T09:00:00Z'),

        ('TX-883655', 'Corner Market', 'Groceries',
         -5410, 280125, '2026-11-24T09:00:00Z'),

        ('TX-883520', 'Transfer from Maya Cohen', 'Transfer',
         12000, 285535, '2026-11-22T09:00:00Z'),

        ('TX-883401', 'Streamly subscription', 'Subscriptions',
         -1299, 273535, '2026-11-20T09:00:00Z')
) AS demo (
    ref,
    description,
    category,
    amount_cents,
    balance_after_cents,
    created_at
)
WHERE accounts.account_number = '099-100245';


-- Matching entries for internal transfers.
INSERT INTO transactions (
    account_id,
    ref,
    description,
    category,
    amount_cents,
    balance_after_cents,
    created_at
)
SELECT
    accounts.id,
    demo.ref,
    demo.description,
    demo.category,
    demo.amount_cents,
    demo.balance_after_cents,
    demo.created_at::TIMESTAMPTZ
FROM (
    VALUES
        ('099-100317', 'TX-884077',
         'Rent from Dana Katz', 'Housing',
         145000, 894000, '2026-12-01T09:00:00Z'),

        ('099-100388', 'TX-883870',
         'Transfer to current account', 'Internal',
         -50000, 1240000, '2026-11-28T09:00:00Z'),

        ('099-100512', 'TX-883520',
         'Transfer to Dana Katz', 'Transfer',
         -12000, 230560, '2026-11-22T09:00:00Z')
) AS demo (
    account_number,
    ref,
    description,
    category,
    amount_cents,
    balance_after_cents,
    created_at
)
JOIN accounts
    ON accounts.account_number = demo.account_number;

-- Additional historical transactions for pagination testing.
INSERT INTO transactions (
    account_id,
    ref,
    description,
    category,
    amount_cents,
    balance_after_cents,
    created_at
)
SELECT
    accounts.id,
    'TX-DEMO-' || n,
    'Daily purchase',
    'Groceries',
    -1000,
    274834 + (33 - n) * 1000,
    TIMESTAMPTZ '2026-11-20T09:00:00Z'
        - n * INTERVAL '1 day'
FROM accounts
CROSS JOIN generate_series(1, 33) AS series(n)
WHERE accounts.account_number = '099-100245';