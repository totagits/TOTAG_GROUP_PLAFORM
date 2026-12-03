-- Activation authority must be provisioned explicitly for each organization.
INSERT INTO codex_staging.iam_permissions(code,description) VALUES
('accounts.activate','Activate eligible enterprise employees within explicitly authorized organizations');
