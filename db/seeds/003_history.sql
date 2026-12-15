-- Match fixtures to the stable account numbers from the accounts seed.
INSERT INTO statements (account_id, month, file_path)
SELECT accounts.id, demo.month, demo.file_path
FROM (
    VALUES
        ('099-100245', DATE '2026-08-01', 'dana-katz-2026-08.pdf'),
        ('099-100245', DATE '2026-09-01', 'dana-katz-2026-09.pdf'),
        ('099-100245', DATE '2026-10-01', 'dana-katz-2026-10.pdf'),
        ('099-100245', DATE '2026-11-01', 'dana-katz-2026-11.pdf'),
        ('099-100317', DATE '2026-11-01', 'yoav-levi-2026-11.pdf')
) AS demo (account_number, month, file_path)
JOIN accounts ON accounts.account_number = demo.account_number;
