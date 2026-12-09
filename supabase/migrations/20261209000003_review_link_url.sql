-- Review links stay copyable from the dashboard: the full link (with its token) is kept
-- encrypted with AES-GCM under a key derived from the API's signing secret. Lookups still
-- use token_hash only. Links created before this migration have no stored URL.
ALTER TABLE review_links ADD COLUMN url_enc TEXT;
