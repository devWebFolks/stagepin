-- /pricing and /pricing/ are one page: the path is kept without the slash at its end.
UPDATE comments SET page_path = COALESCE(NULLIF(rtrim(page_path, '/'), ''), '/')
 WHERE page_path <> '/' AND page_path LIKE '%/';

-- A hash of the caller's address, for the limit on new guest sessions. Cleared after a day.
ALTER TABLE guests ADD COLUMN ip_hash TEXT;
CREATE INDEX guests_ip_idx ON guests (ip_hash, created_at) WHERE ip_hash IS NOT NULL;
CREATE INDEX guests_link_created_idx ON guests (review_link_id, created_at);

-- This browser session has shown that the email is theirs, with a code sent to it. Only then
-- does it act for the client's other sessions. Sessions from before keep what they had.
ALTER TABLE guests ADD COLUMN email_verified BOOLEAN NOT NULL DEFAULT FALSE;
UPDATE guests SET email_verified = TRUE WHERE client_id IS NOT NULL;

-- Where a site opens when that is not https on the usual port: { "host": "http://host:3000" }.
ALTER TABLE projects ADD COLUMN site_origins TEXT NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(site_origins::jsonb) = 'object');
