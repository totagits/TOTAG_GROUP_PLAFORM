-- FA-02B: internal organizational foundation only. No account grants or credentials.
CREATE TABLE codex_staging.iam_organizations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 code text NOT NULL UNIQUE CHECK (code ~ '^[a-z][a-z0-9_]{1,39}$'),
 name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 160),
 kind text NOT NULL CHECK (kind IN ('headquarters','subsidiary')),
 active boolean NOT NULL DEFAULT true,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX iam_one_headquarters ON codex_staging.iam_organizations(kind) WHERE kind='headquarters';
CREATE TABLE codex_staging.iam_departments (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 organization_id uuid NOT NULL REFERENCES codex_staging.iam_organizations(id),
 code text NOT NULL CHECK (code ~ '^[a-z][a-z0-9_]{1,39}$'),
 name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 160),
 active boolean NOT NULL DEFAULT true,
 UNIQUE (organization_id,code), UNIQUE (organization_id,id)
);
CREATE TABLE codex_staging.iam_positions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 organization_id uuid NOT NULL REFERENCES codex_staging.iam_organizations(id),
 department_id uuid NOT NULL,
 title text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 160),
 active boolean NOT NULL DEFAULT true,
 FOREIGN KEY (organization_id,department_id) REFERENCES codex_staging.iam_departments(organization_id,id),
 UNIQUE (organization_id,department_id,id), UNIQUE (department_id,title)
);
CREATE TABLE codex_staging.iam_roles (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 organization_id uuid NOT NULL REFERENCES codex_staging.iam_organizations(id),
 code text NOT NULL CHECK (code ~ '^[a-z][a-z0-9_]{1,39}$'),
 name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 160),
 active boolean NOT NULL DEFAULT true,
 UNIQUE (organization_id,code), UNIQUE (organization_id,id)
);
CREATE TABLE codex_staging.iam_permissions (
 code text PRIMARY KEY CHECK (code ~ '^[a-z][a-z0-9_]*[.][a-z][a-z0-9_]*$'),
 description text NOT NULL
);
CREATE TABLE codex_staging.iam_role_permissions (
 role_id uuid NOT NULL REFERENCES codex_staging.iam_roles(id),
 permission_code text NOT NULL REFERENCES codex_staging.iam_permissions(code),
 PRIMARY KEY (role_id,permission_code)
);
CREATE TABLE codex_staging.iam_assignments (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 account_id uuid NOT NULL REFERENCES codex_staging.accounts(id),
 organization_id uuid NOT NULL REFERENCES codex_staging.iam_organizations(id),
 department_id uuid,
 position_id uuid,
 role_id uuid NOT NULL,
 active boolean NOT NULL DEFAULT true,
 created_at timestamptz NOT NULL DEFAULT now(),
 CHECK (position_id IS NULL OR department_id IS NOT NULL),
 FOREIGN KEY (organization_id,department_id) REFERENCES codex_staging.iam_departments(organization_id,id),
 FOREIGN KEY (organization_id,department_id,position_id) REFERENCES codex_staging.iam_positions(organization_id,department_id,id),
 FOREIGN KEY (organization_id,role_id) REFERENCES codex_staging.iam_roles(organization_id,id),
 UNIQUE NULLS NOT DISTINCT (account_id,organization_id,department_id,position_id,role_id)
);
CREATE INDEX iam_assignment_account_scope ON codex_staging.iam_assignments(account_id,organization_id) WHERE active;
CREATE TABLE codex_staging.iam_audit_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 actor_id uuid NOT NULL REFERENCES codex_staging.accounts(id),
 organization_id uuid NOT NULL REFERENCES codex_staging.iam_organizations(id),
 action text NOT NULL CHECK (length(action) BETWEEN 1 AND 80),
 subject_id uuid NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO codex_staging.iam_organizations(code,name,kind) VALUES
 ('hq','TOTAG GROUP OF COMPANIES LTD','headquarters'),
 ('cargo','Cargo Handling and Logistics','subsidiary'),
 ('farm','TOTAG FARM','subsidiary'),
 ('petroleum','Petroleum Services','subsidiary'),
 ('construction','General Construction','subsidiary'),
 ('merchandise','General Merchandise','subsidiary'),
 ('it','IT Services and SaaS','subsidiary'),
 ('catering','Catering and Events Services','subsidiary'),
 ('stationery','Stationery','subsidiary'),
 ('solar','Solar Energy and Smart Power','subsidiary');
-- No permissions assigned or admin bootstrap in this milestone.
-- Runtime reads only until audited mutation endpoints and authorization are implemented.
REVOKE ALL ON codex_staging.iam_organizations,codex_staging.iam_departments,codex_staging.iam_positions,codex_staging.iam_roles,codex_staging.iam_permissions,codex_staging.iam_role_permissions,codex_staging.iam_assignments,codex_staging.iam_audit_events FROM PUBLIC,codex_staging_app;
GRANT SELECT ON codex_staging.iam_organizations,codex_staging.iam_departments,codex_staging.iam_positions,codex_staging.iam_roles,codex_staging.iam_permissions,codex_staging.iam_role_permissions,codex_staging.iam_assignments,codex_staging.iam_audit_events TO codex_staging_app;
