-- The sign-in email carries a six-digit code next to the link. Only its hash is kept,
-- and each code allows a few wrong tries before it stops working.
ALTER TABLE login_tokens ADD COLUMN code_hash TEXT;
ALTER TABLE login_tokens ADD COLUMN code_attempts INTEGER NOT NULL DEFAULT 0;
