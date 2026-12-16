-- Images a reviewer adds to a comment, up to five, in the order they were added. The
-- automatic screenshot stays apart in comments.screenshot_path.
CREATE TABLE comment_images (
  comment_id  TEXT NOT NULL REFERENCES comments(id) ON DELETE CASCADE,
  position    INTEGER NOT NULL CHECK (position BETWEEN 0 AND 4),
  -- One upload belongs to one comment.
  object_key  TEXT NOT NULL UNIQUE,
  PRIMARY KEY (comment_id, position)
);

ALTER TABLE comment_images ENABLE ROW LEVEL SECURITY;

-- The automatic screenshot is taken without asking the reviewer; the project owner can turn it off.
ALTER TABLE projects ADD COLUMN auto_screenshot BOOLEAN NOT NULL DEFAULT TRUE;
