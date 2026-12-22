-- Help centre articles for the public Home page search (GET /api/help?q=).
INSERT INTO help_articles (title, body)
VALUES
    ('How do I reset my password?', 'Use the "Forgot password" link on the login page, or call our support line. For your safety, never share your password with anyone, including bank staff.'),
    ('Why is my account locked?', 'Accounts are locked after suspicious activity or by an administrator.'),
    ('How do transfers work?', 'Go to Transfers, choose the account to pay from, enter the receiving account number and the amount. Transfers inside Bastion Bank arrive at once.'),
    ('What is my daily transfer limit?', 'Each account has a daily limit shown on the Transfers page. A transfer that would go over the limit is declined.'),
    ('How do I contact support?', 'Log in and open Support to create a ticket. You can follow the replies from our team in the same place.'),
    ('How do I download a statement?', 'Open Statements from the sidebar and pick the month you need. Statements are available for the last 12 months.');
