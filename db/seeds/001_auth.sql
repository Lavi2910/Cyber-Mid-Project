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

-- Help centre articles for the public Home page search (GET /api/help?q=).
INSERT INTO help_articles (title, body)
VALUES
    ('How do I reset my password?', 'Use the "Forgot password" link on the login page, or call our support line. For your safety, never share your password with anyone, including bank staff.'),
    ('Why is my account locked?', 'Accounts are locked after suspicious activity or by an administrator. Open a support ticket and our team will help you unlock it.'),
    ('How do transfers work?', 'Go to Transfers, choose the account to pay from, enter the receiving account number and the amount. Transfers inside Bastion Bank arrive at once.'),
    ('What is my daily transfer limit?', 'Each account has a daily limit shown on the Transfers page. A transfer that would go over the limit is declined.'),
    ('How do I contact support?', 'Log in and open Support to create a ticket. You can follow the replies from our team in the same place.'),
    ('How do I download a statement?', 'Open Statements from the sidebar and pick the month you need. Statements are available for the last 12 months.');
