-- The 5 users from the design. They all share SEED_USER_PASSWORD (from .env), stored as a bcrypt hash (cost 10).
INSERT INTO users (id, username, password_hash, display_name, role, status)
VALUES
    (100001, 'admin', crypt(current_setting('app.seed_user_password'), gen_salt('bf', 10)), 'Site Administrator', 'admin', 'active'),
    (100245, 'dana.k', crypt(current_setting('app.seed_user_password'), gen_salt('bf', 10)), 'Dana Katz', 'customer', 'active'),
    (100317, 'yoav.l', crypt(current_setting('app.seed_user_password'), gen_salt('bf', 10)), 'Yoav Levi', 'customer', 'active'),
    (100512, 'maya.c', crypt(current_setting('app.seed_user_password'), gen_salt('bf', 10)), 'Maya Cohen', 'customer', 'active'),
    (100688, 'omer.s', crypt(current_setting('app.seed_user_password'), gen_salt('bf', 10)), 'Omer Shapiro', 'customer', 'locked');

-- Fixed ids above don't move the id counter, so move it past them for users added later.
SELECT setval(pg_get_serial_sequence('users', 'id'), (SELECT max(id) FROM users));
