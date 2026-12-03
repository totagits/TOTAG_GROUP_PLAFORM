-- FA-02C3: organization-owned onboarding records; no implicit grants.
INSERT INTO codex_staging.iam_permissions(code,description) VALUES
('accounts.read','View organization-owned onboarding accounts'),
('accounts.manage','Create and maintain organization-owned onboarding accounts');
CREATE TABLE codex_staging.iam_account_profiles (
 account_id uuid PRIMARY KEY REFERENCES codex_staging.accounts(id),
 organization_id uuid NOT NULL REFERENCES codex_staging.iam_organizations(id),
 display_name text NOT NULL CHECK(length(btrim(display_name)) BETWEEN 1 AND 160),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX iam_account_profiles_org ON codex_staging.iam_account_profiles(organization_id,account_id);
REVOKE ALL ON codex_staging.iam_account_profiles FROM PUBLIC,codex_staging_app;
GRANT SELECT,INSERT ON codex_staging.iam_account_profiles TO codex_staging_app;
GRANT UPDATE(display_name) ON codex_staging.iam_account_profiles TO codex_staging_app;
