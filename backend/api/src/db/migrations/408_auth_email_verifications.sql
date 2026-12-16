-- 408_auth_email_verifications.sql
--
-- Email-verification tokens for the account email address (onboarding/auth
-- closure — the verify-email completion path).
--
-- Why a dedicated table instead of reusing auth_magic_links: the two token
-- families have different semantics and must not share a lifecycle.
--   - auth_magic_links authenticates an identity and may target an address
--     with no account yet (user_id NULL); consuming it issues a session.
--   - auth_email_verifications binds a token to a KNOWN user (user_id NOT
--     NULL) and consumes it by setting users.email_verified_at. It never
--     issues credentials.
-- Sharing the table would force one lifecycle to serve two meanings and
-- would let a verification token be replayed as a login link.
--
-- Token shape follows the auth_magic_links pattern exactly: opaque token
-- stored only as a hash (hashOpaqueValue), short expiry, single-use via
-- consumed_at, request environment captured for audit.

CREATE TABLE IF NOT EXISTS auth_email_verifications (
  id BIGSERIAL PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  consumed_at TIMESTAMPTZ,
  requested_ip TEXT,
  requested_user_agent TEXT
);

-- Per-user issuance history: the "request a new link" recovery path and
-- the sibling-consumption query on confirm both scan by user.
CREATE INDEX IF NOT EXISTS auth_email_verifications_user_idx
  ON auth_email_verifications (user_id, created_at DESC);

COMMENT ON TABLE auth_email_verifications IS
  'Single-use email-verification tokens. Consuming a valid, unexpired token sets users.email_verified_at; the token never grants a session. user_id is NOT NULL — verification always binds to a known account (unlike auth_magic_links, which may target unknown addresses).';
