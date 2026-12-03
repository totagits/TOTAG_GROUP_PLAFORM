INSERT INTO codex_staging.iam_permissions(code,description) VALUES
('audit.read','Read administrative audit events within an explicitly authorized organization');

CREATE INDEX iam_audit_org_recent ON codex_staging.iam_audit_events
 (organization_id,created_at DESC,id DESC);
