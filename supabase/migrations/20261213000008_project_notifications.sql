-- Where a project sends alerts about new comments. One row per project and channel kind,
-- so email and other services can be added next to Slack later. `config_enc` holds the
-- channel settings (for Slack: the Incoming Webhook URL) encrypted with the API secret:
-- a webhook URL is a credential, anyone holding it can post to the channel.
CREATE TABLE project_notifications (
  project_id  TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  kind        TEXT NOT NULL CHECK (kind IN ('slack')),
  config_enc  TEXT NOT NULL,
  -- Shown in the dashboard so people can tell which webhook is connected without the secret.
  hint        TEXT NOT NULL,
  created_by  TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at  TEXT NOT NULL DEFAULT iso_now(),
  updated_at  TEXT NOT NULL DEFAULT iso_now(),
  PRIMARY KEY (project_id, kind)
);
ALTER TABLE project_notifications ENABLE ROW LEVEL SECURITY;
