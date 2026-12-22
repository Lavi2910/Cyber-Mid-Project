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
