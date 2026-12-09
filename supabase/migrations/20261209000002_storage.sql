-- Private bucket for screenshots. Only the API (service key) reads and writes it; there
-- are no storage policies, so anon and authenticated users get nothing.
-- Skipped where the storage schema does not exist (local tests on PGlite).
DO $migration$
BEGIN
  IF to_regclass('storage.buckets') IS NOT NULL THEN
    INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    VALUES ('screenshots', 'screenshots', false, 5242880, ARRAY['image/png', 'image/jpeg', 'image/webp'])
    ON CONFLICT (id) DO NOTHING;
  END IF;
END
$migration$;
