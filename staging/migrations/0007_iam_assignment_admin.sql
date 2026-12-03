INSERT INTO codex_staging.iam_permissions(code,description) VALUES
('assignments.read','View assignments within authorized organization'),
('assignments.manage','Manage eligible inactive staff assignments');
GRANT INSERT ON codex_staging.iam_assignments TO codex_staging_app;
GRANT UPDATE(active) ON codex_staging.iam_assignments TO codex_staging_app;
-- No account activation, deletion, or credential changes.
