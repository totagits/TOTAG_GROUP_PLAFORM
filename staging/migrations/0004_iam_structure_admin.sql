-- FA-02C1: organization administration only; no implicit account grants.
INSERT INTO codex_staging.iam_permissions(code,description) VALUES
('structure.read','View organization structure'),
('structure.manage','Manage departments and positions within assigned organization');
GRANT INSERT ON codex_staging.iam_departments,codex_staging.iam_positions TO codex_staging_app;
GRANT UPDATE(name,active) ON codex_staging.iam_departments TO codex_staging_app;
GRANT UPDATE(title,active) ON codex_staging.iam_positions TO codex_staging_app;
GRANT INSERT ON codex_staging.iam_audit_events TO codex_staging_app;
