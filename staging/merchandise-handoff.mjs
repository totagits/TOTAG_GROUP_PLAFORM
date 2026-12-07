import { z } from 'zod';

const empty = z.object({}).strict();
const receipt = z.object({
  reference:z.string().trim().toUpperCase().regex(/^RFQ-[A-Z0-9-]{4,40}$/),
  amount:z.string().trim().regex(/^\d{1,12}\.\d{2}$/),
}).strict();
const waitingForFinance = ['awaiting_finance'];
export const handoffTransitions = {
  'submit-receipt': { role:'employee', from:['awaiting_receipt','receipt_rejected'], to:'awaiting_finance', schema:receipt },
  'verify-receipt': { role:'finance_reviewer', from:waitingForFinance, to:kind=>kind==='project'?'ready_for_implementation':'ready_to_pack', schema:receipt },
  'return-receipt': { role:'finance_reviewer', from:waitingForFinance, to:'receipt_rejected', schema:z.object({note:z.string().trim().min(1).max(500)}).strict() },
  pack: { role:'merchandise_warehouse', from:['ready_to_pack'], to:'ready_to_dispatch', schema:empty },
  dispatch: { role:'merchandise_delivery', from:['ready_to_dispatch'], to:'out_for_delivery', schema:empty },
  deliver: { role:'merchandise_delivery', from:['out_for_delivery'], to:'delivered', schema:empty },
  'start-implementation': { role:'merchandise_implementation', from:['ready_for_implementation'], to:'implementation_in_progress', schema:empty },
  'complete-implementation': { role:'merchandise_implementation', from:['implementation_in_progress'], to:'implementation_completed', schema:empty },
};

export const fulfillmentScopes = {
  merchandise_warehouse: ['ready_to_pack','ready_to_dispatch','out_for_delivery','delivered'],
  merchandise_delivery: ['ready_to_dispatch','out_for_delivery','delivered'],
  merchandise_implementation: ['ready_for_implementation','implementation_in_progress','implementation_completed'],
};

const fail = (status,error) => ({status,error});

export async function advanceHandoff(db, actor, request, handoff, action, transition, data) {
  if (!handoff) return fail(409,'The customer must accept a quote first.');
  if (actor.role!==transition.role || (actor.role==='employee' && request.buyer_id!==actor.id)) {
    return fail(403,'This action requires the assigned role.');
  }
  if (!transition.from.includes(handoff.fulfillment_status)) {
    return fail(409,'This action is unavailable for the current status.');
  }

  const amount=data.amount?BigInt(data.amount.replace('.','')):null;
  if (action==='submit-receipt' && amount===0n) return fail(400,'Enter a positive test receipt amount.');
  if (action==='verify-receipt' &&
    (data.reference!==handoff.receipt_reference || amount!==BigInt(handoff.receipt_amount_cents) || amount!==BigInt(handoff.total_cents))) {
    return fail(409,'The reference and amount must match the submitted receipt and accepted quote.');
  }

  const next=typeof transition.to==='function'?transition.to(handoff.kind):transition.to;
  const submitted=action==='submit-receipt';
  try {
    await db.query(`UPDATE codex_staging.merchandise_quote_handoffs
      SET fulfillment_status=$2,receipt_reference=$3,receipt_amount_cents=$4,finance_note=$5
      WHERE id=$1`,[handoff.id,next,submitted?data.reference:handoff.receipt_reference,
      submitted?amount.toString():handoff.receipt_amount_cents,data.note??null]);
  } catch (error) {
    if (error.code==='23505') return fail(409,'That test receipt reference is already assigned to another quote.');
    throw error;
  }
  return {status:200,id:handoff.id};
}
