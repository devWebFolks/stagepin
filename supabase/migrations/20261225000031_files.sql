-- Comments take files too, such as a PDF or a ZIP. They share the five places with the images and
-- come after them; a row with a name is a file.
ALTER TABLE comment_images ADD COLUMN file_name TEXT;

-- One file may take 10 MB, as all of a comment's together. Types a browser would run stay out:
-- anything it cannot show by itself is stored as plain bytes.
-- Skipped where the storage schema does not exist (local tests on PGlite).
DO $migration$
BEGIN
  IF to_regclass('storage.buckets') IS NOT NULL THEN
    UPDATE storage.buckets
       SET file_size_limit = 10485760,
           allowed_mime_types = ARRAY['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'application/pdf',
                                      'video/mp4', 'video/quicktime', 'video/webm', 'application/octet-stream']
     WHERE id = 'screenshots';
  END IF;
END
$migration$;
