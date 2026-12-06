-- Ticket IDs and the owner of #4421 come from the shared spec.
-- Other details are demo data until the Support design is available.
INSERT INTO tickets (id, user_id, subject, status, created_at, updated_at)
VALUES
    (4417, 100245, 'Question about a transfer', 'open',
     '2026-12-02T10:00:00Z', '2026-12-02T11:00:00Z'),
    (4390, 100245, 'Help finding a statement', 'open',
     '2026-11-29T09:30:00Z', '2026-11-29T09:30:00Z'),
    (4312, 100245, 'Updating my contact details', 'closed',
     '2026-11-22T08:30:00Z', '2026-11-22T10:00:00Z'),
    (4421, 100688, 'My account is locked', 'open',
     '2026-12-03T08:00:00Z', '2026-12-03T08:00:00Z');

INSERT INTO ticket_messages (ticket_id, author_id, is_staff, body, created_at)
VALUES
    (4417, 100245, false,
     'Where can I check if my rent transfer went through?', '2026-12-02T10:00:00Z'),
    (4417, 100001, true,
     'You can find the transfer and its reference under Transactions.', '2026-12-02T11:00:00Z'),
    (4390, 100245, false,
     'Where can I download my November statement?', '2026-11-29T09:30:00Z'),
    (4312, 100245, false,
     'How do I change the phone number on my profile?', '2026-11-22T08:30:00Z'),
    (4312, 100001, true,
     'Open Profile & security to update your contact details.', '2026-11-22T10:00:00Z'),
    (4421, 100688, false,
     'My account is locked. Can you help me regain access?', '2026-12-03T08:00:00Z');

-- Explicit identity values do not advance the sequence.
SELECT setval(pg_get_serial_sequence('tickets', 'id'), (SELECT max(id) FROM tickets));
