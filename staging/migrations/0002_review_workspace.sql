CREATE TABLE codex_staging.accounts (
 id uuid PRIMARY KEY,username text UNIQUE NOT NULL,password_hash text NOT NULL,
 role text NOT NULL CHECK(role IN ('staging_admin','finance_reviewer','hr_manager','catering_manager','employee','auditor')),
 active boolean NOT NULL DEFAULT true,created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE codex_staging.sessions (
 token_hash text PRIMARY KEY,account_id uuid NOT NULL REFERENCES codex_staging.accounts(id) ON DELETE CASCADE,
 credential_tag text NOT NULL,expires_at timestamptz NOT NULL
);
CREATE TABLE codex_staging.review_tasks (
 id uuid PRIMARY KEY,owner_id uuid NOT NULL REFERENCES codex_staging.accounts(id),
 area text NOT NULL CHECK(area IN ('general','finance','hr','catering')),
 title text NOT NULL CHECK(length(title) BETWEEN 1 AND 160),
 status text NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','submitted','approved')),
 approved_by uuid REFERENCES codex_staging.accounts(id),created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE codex_staging.audit_events (
 id bigserial PRIMARY KEY,actor_id uuid REFERENCES codex_staging.accounts(id),
 action text NOT NULL,subject_id uuid,created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON codex_staging.sessions(expires_at);
