-- Local development seed for M0: one user, workspace and project.
-- Sign in locally as dev@stagepin.local; the magic link is printed in the wrangler log.
INSERT OR IGNORE INTO users (id, email)
  VALUES ('00000000-0000-4000-8000-000000000001', 'dev@stagepin.local');
INSERT OR IGNORE INTO workspaces (id, name)
  VALUES ('00000000-0000-4000-8000-000000000002', 'Dev workspace');
INSERT OR IGNORE INTO workspace_members (id, workspace_id, user_id, role)
  VALUES ('00000000-0000-4000-8000-000000000003', '00000000-0000-4000-8000-000000000002',
          '00000000-0000-4000-8000-000000000001', 'owner');
INSERT OR IGNORE INTO projects (id, workspace_id, name, public_key, allowed_hosts)
  VALUES ('00000000-0000-4000-8000-000000000004', '00000000-0000-4000-8000-000000000002',
          'Plain fixture', 'proj_dev0000000000001', '["localhost","127.0.0.1"]');
