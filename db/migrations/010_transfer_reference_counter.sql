CREATE TABLE transfer_reference_counters (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    last_value INTEGER NOT NULL CHECK (last_value BETWEEN 0 AND 999999)
);

INSERT INTO transfer_reference_counters (id, last_value) VALUES (1, 0);

CREATE INDEX transactions_ref_idx ON transactions (ref);
