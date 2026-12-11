-- Local development seed: one user, workspace and project.
-- Sign in locally as dev@stagepin.local; the magic link is printed in the server log.
INSERT INTO users (id, email)
  VALUES ('00000000-0000-4000-8000-000000000001', 'dev@stagepin.local') ON CONFLICT DO NOTHING;
INSERT INTO workspaces (id, name)
  VALUES ('00000000-0000-4000-8000-000000000002', 'Dev workspace') ON CONFLICT DO NOTHING;
INSERT INTO workspace_members (id, workspace_id, user_id, role)
  VALUES ('00000000-0000-4000-8000-000000000003', '00000000-0000-4000-8000-000000000002',
          '00000000-0000-4000-8000-000000000001', 'owner') ON CONFLICT DO NOTHING;
INSERT INTO projects (id, workspace_id, name, public_key, allowed_hosts)
  VALUES ('00000000-0000-4000-8000-000000000004', '00000000-0000-4000-8000-000000000002',
          'Plain fixture', 'proj_dev0000000000001', '["localhost","127.0.0.1"]') ON CONFLICT DO NOTHING;
