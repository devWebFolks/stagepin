-- When the widget last started on one of the project's staging hosts (or the install check
-- last found the snippet there). NULL: not installed yet.
ALTER TABLE projects ADD COLUMN widget_seen_at TEXT;

-- Guest comments up to this moment have been emailed to the team.
ALTER TABLE projects ADD COLUMN notified_at TEXT;

-- Review rounds are called rounds everywhere now. Names people typed themselves stay.
UPDATE versions SET name = 'Round ' || number WHERE name = 'Version ' || number;
