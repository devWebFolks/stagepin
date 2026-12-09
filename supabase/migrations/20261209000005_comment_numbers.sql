-- Comment numbers are unique per project across every review link, forever. They used to
-- come from MAX(number) + 1, which reused a number once the newest comment was purged by
-- the retention job, and made two simultaneous posts collide. A per-project counter that
-- only grows fixes both: the row lock on the project serialises concurrent posts.
ALTER TABLE projects ADD COLUMN comment_seq INTEGER NOT NULL DEFAULT 0;

UPDATE projects
   SET comment_seq = COALESCE((SELECT MAX(number) FROM comments WHERE comments.project_id = projects.id), 0);
