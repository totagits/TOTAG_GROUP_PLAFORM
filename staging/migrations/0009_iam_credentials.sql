INSERT INTO codex_staging.iam_permissions(code,description) VALUES
('accounts.credentials','Issue employee password setup and reset codes'),
('accounts.suspend','Suspend employees and revoke their sessions');

CREATE TABLE codex_staging.iam_password_setups (
 account_id uuid PRIMARY KEY REFERENCES codex_staging.iam_account_profiles(account_id),
 token_hash text NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
 expires_at timestamptz NOT NULL
);
REVOKE ALL ON codex_staging.iam_password_setups FROM PUBLIC,codex_staging_app;
GRANT SELECT,INSERT,DELETE ON codex_staging.iam_password_setups TO codex_staging_app;
