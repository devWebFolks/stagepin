-- Magic-link rate limits are per email and per IP (spec section 5).
ALTER TABLE login_tokens ADD COLUMN request_ip TEXT;
CREATE INDEX login_tokens_ip_idx ON login_tokens (request_ip, created_at);
-- Speeds up the per-token comment write rate limit.
CREATE INDEX comments_author_user_idx ON comments (author_user_id, created_at);
CREATE INDEX comments_author_guest_idx ON comments (author_guest_id, created_at);
