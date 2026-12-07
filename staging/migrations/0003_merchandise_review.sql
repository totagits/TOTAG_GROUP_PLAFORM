ALTER TABLE codex_staging.accounts DROP CONSTRAINT accounts_role_check;
ALTER TABLE codex_staging.accounts ADD CONSTRAINT accounts_role_check
  CHECK (role IN ('staging_admin','finance_reviewer','hr_manager','catering_manager',
                  'employee','auditor','merchandise_warehouse','merchandise_delivery'));

CREATE TABLE codex_staging.merchandise_orders (
  id uuid PRIMARY KEY,
  buyer_id uuid NOT NULL REFERENCES codex_staging.accounts(id),
  product_id integer NOT NULL REFERENCES public.products(id),
  product_name text NOT NULL,
  quantity integer NOT NULL CHECK (quantity BETWEEN 1 AND 100),
  subtotal numeric(10,2) NOT NULL,
  delivery_fee numeric(10,2) NOT NULL,
  total numeric(10,2) NOT NULL CHECK (total = subtotal + delivery_fee),
  status text NOT NULL DEFAULT 'awaiting_receipt'
    CHECK (status IN ('awaiting_receipt','awaiting_finance','payment_verified','packed','out_for_delivery','delivered')),
  receipt_reference text UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON codex_staging.merchandise_orders (buyer_id, created_at DESC);
GRANT SELECT, INSERT ON codex_staging.merchandise_orders TO codex_staging_app;
GRANT UPDATE (status, receipt_reference) ON codex_staging.merchandise_orders TO codex_staging_app;

INSERT INTO public.products(sku,name,description,category,price,stock_quantity)
VALUES ('STG-MERCH-CHAIR','Synthetic office chair','Merchandise staging fixture.','Staging fixtures',12.50,10)
ON CONFLICT (sku) DO NOTHING;
