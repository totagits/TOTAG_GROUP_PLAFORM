ALTER TABLE codex_staging.accounts DROP CONSTRAINT accounts_role_check;
ALTER TABLE codex_staging.accounts ADD CONSTRAINT accounts_role_check
  CHECK (role IN ('staging_admin','finance_reviewer','hr_manager','catering_manager',
                  'employee','auditor','merchandise_warehouse','merchandise_delivery','merchandise_sales'));

CREATE TABLE codex_staging.merchandise_rfqs (
  id uuid PRIMARY KEY,
  buyer_id uuid NOT NULL REFERENCES codex_staging.accounts(id),
  assigned_to uuid REFERENCES codex_staging.accounts(id),
  offer text NOT NULL,
  brief text NOT NULL CHECK (length(brief) BETWEEN 1 AND 2000),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON codex_staging.merchandise_rfqs(buyer_id, created_at DESC);
CREATE INDEX ON codex_staging.merchandise_rfqs(assigned_to, created_at DESC);

CREATE TABLE codex_staging.merchandise_rfq_messages (
  id uuid PRIMARY KEY,
  rfq_id uuid NOT NULL REFERENCES codex_staging.merchandise_rfqs(id),
  author_id uuid NOT NULL REFERENCES codex_staging.accounts(id),
  body text NOT NULL CHECK (length(body) BETWEEN 1 AND 4000),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON codex_staging.merchandise_rfq_messages(rfq_id, created_at, id);

CREATE TABLE codex_staging.merchandise_quote_versions (
  rfq_id uuid NOT NULL REFERENCES codex_staging.merchandise_rfqs(id),
  version integer NOT NULL CHECK (version >= 1),
  line_items jsonb NOT NULL,
  total_cents bigint NOT NULL CHECK (total_cents > 0),
  scope text NOT NULL,
  delivery text NOT NULL,
  payment_terms text NOT NULL,
  expires_on date NOT NULL,
  issued_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (rfq_id, version)
);

CREATE TABLE codex_staging.merchandise_quote_handoffs (
  id uuid PRIMARY KEY,
  rfq_id uuid NOT NULL UNIQUE,
  version integer NOT NULL,
  kind text NOT NULL CHECK(kind IN ('order','project')),
  accepted_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (rfq_id, version) REFERENCES codex_staging.merchandise_quote_versions(rfq_id, version)
);

-- Preserve the original owner, ID, date and brief of previously submitted storefront requests.
INSERT INTO codex_staging.merchandise_rfqs(id,buyer_id,offer,brief,created_at)
SELECT t.id,t.owner_id,m.parts[1],m.parts[2],t.created_at
FROM codex_staging.review_tasks t
JOIN codex_staging.accounts a ON a.id=t.owner_id
CROSS JOIN LATERAL regexp_match(t.title,'^Merchandise quote · ([^·]+) · (.+)$') m(parts)
WHERE m.parts IS NOT NULL AND t.area='general' AND t.status IN ('submitted','approved') AND a.role='employee'
ON CONFLICT (id) DO NOTHING;

GRANT SELECT,INSERT ON codex_staging.merchandise_rfqs,codex_staging.merchandise_rfq_messages,
  codex_staging.merchandise_quote_versions,codex_staging.merchandise_quote_handoffs TO codex_staging_app;
GRANT UPDATE (assigned_to) ON codex_staging.merchandise_rfqs TO codex_staging_app;
