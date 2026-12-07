ALTER TABLE codex_staging.accounts DROP CONSTRAINT accounts_role_check;
ALTER TABLE codex_staging.accounts ADD CONSTRAINT accounts_role_check
  CHECK (role IN ('staging_admin','finance_reviewer','hr_manager','catering_manager','employee','auditor',
    'merchandise_warehouse','merchandise_delivery','merchandise_sales','merchandise_implementation'));

ALTER TABLE codex_staging.merchandise_quote_handoffs
  ADD COLUMN fulfillment_status text NOT NULL DEFAULT 'awaiting_receipt',
  ADD COLUMN receipt_reference text UNIQUE,
  ADD COLUMN receipt_amount_cents bigint CHECK (receipt_amount_cents >= 1),
  ADD COLUMN finance_note text,
  ADD CONSTRAINT handoff_status_valid CHECK (
    fulfillment_status IN ('awaiting_receipt','awaiting_finance','receipt_rejected')
    OR (kind='order' AND fulfillment_status IN ('ready_to_pack','ready_to_dispatch','out_for_delivery','delivered'))
    OR (kind='project' AND fulfillment_status IN ('ready_for_implementation','implementation_in_progress','implementation_completed'))
  ),
  ADD CONSTRAINT handoff_receipt_valid CHECK (
    (fulfillment_status='awaiting_receipt' AND receipt_reference IS NULL AND receipt_amount_cents IS NULL)
    OR (fulfillment_status<>'awaiting_receipt' AND receipt_reference IS NOT NULL AND receipt_amount_cents IS NOT NULL)
  );

GRANT UPDATE (fulfillment_status,receipt_reference,receipt_amount_cents,finance_note)
ON codex_staging.merchandise_quote_handoffs TO codex_staging_app;
