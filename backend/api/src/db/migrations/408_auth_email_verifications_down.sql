-- Rollback: drop the email-verification token table. Accounts keep their
-- users.email_verified_at history (the column predates this table); only
-- the ability to send/complete verification links is removed, and the
-- email row on the verification surface loses its send action.
DROP TABLE IF EXISTS auth_email_verifications;
