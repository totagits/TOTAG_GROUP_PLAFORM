-- Role administration is explicitly provisioned, never inferred from review roles.
INSERT INTO codex_staging.iam_permissions(code,description) VALUES
('roles.read','View organizational roles and permission catalog'),
('roles.manage','Manage unassigned nonprivileged organizational roles');
GRANT INSERT ON codex_staging.iam_roles TO codex_staging_app;
GRANT UPDATE(name,active) ON codex_staging.iam_roles TO codex_staging_app;
GRANT INSERT,DELETE ON codex_staging.iam_role_permissions TO codex_staging_app;
-- No assignment or account mutation grants; no audit update/delete.
