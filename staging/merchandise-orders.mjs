import { Router } from 'express';
import { z } from 'zod';
import { merchandiseDeliveryFees } from '../shared/merchandiseCheckout.ts';

const id = z.string().uuid();
const reference = z.string().trim().toUpperCase().regex(/^STG-[A-Z0-9-]{4,40}$/);
const amount = z.string().regex(/^\d{1,8}\.\d{2}$/);
const checkout = z.object({
  id, productId: z.number().int().positive().max(2147483647),
  quantity: z.number().int().min(1).max(100),
}).strict();

const transitions = {
  receipt: { role: 'employee', from: 'awaiting_receipt', to: 'awaiting_finance',
    input: z.object({reference}).strict() },
  verify: { role: 'finance_reviewer', from: 'awaiting_finance', to: 'payment_verified',
    input: z.object({reference, amount}).strict() },
  pack: { role: 'merchandise_warehouse', from: 'payment_verified', to: 'packed',
    input: z.object({}).strict() },
  dispatch: { role: 'merchandise_delivery', from: 'packed', to: 'out_for_delivery',
    input: z.object({}).strict() },
  deliver: { role: 'merchandise_delivery', from: 'out_for_delivery', to: 'delivered',
    input: z.object({}).strict() },
};
const staffStatuses = {
  finance_reviewer: ['awaiting_finance','payment_verified','packed','out_for_delivery','delivered'],
  merchandise_warehouse: ['payment_verified','packed','out_for_delivery','delivered'],
  merchandise_delivery: ['packed','out_for_delivery','delivered'],
};
const staffRoles = new Set(['finance_reviewer','merchandise_warehouse','merchandise_delivery','staging_admin','auditor']);
const error = (res, status, message) => res.status(status).json({error:message});
const wrap = handler => (req,res,next) => handler(req,res).catch(next);

export function merchandiseOrders(pool) {
  const router = Router();
  router.get('/', wrap(async (req,res) => {
    const {id:actor,role,username} = req.account;
    if (role !== 'employee' && !staffRoles.has(role)) return error(res,403,'Merchandise review role required.');
    const {rows} = await pool.query(`
      SELECT id, product_name, quantity, subtotal, delivery_fee, total, status, receipt_reference
      FROM codex_staging.merchandise_orders
      WHERE $1::boolean OR ($2::boolean AND buyer_id=$3) OR status=ANY($4::text[])
      ORDER BY created_at DESC,id LIMIT 100
    `, [role==='staging_admin'||role==='auditor',role==='employee',actor,staffStatuses[role]||[]]);
    res.json({role, username, orders:rows});
  }));

  router.post('/', wrap(async (req,res) => {
    if (req.account.role !== 'employee') return error(res,403,'Use the synthetic buyer account to place an order.');
    const input = checkout.safeParse(req.body);
    if (!input.success) return error(res,400,'Choose a product and a valid quantity.');
    const {id:order,productId,quantity} = input.data;
    const actor = req.account.id;
    const {rows} = await pool.query(`
      WITH created AS (
        INSERT INTO codex_staging.merchandise_orders
          (id,buyer_id,product_id,product_name,quantity,subtotal,delivery_fee,total)
        SELECT $1,$2,p.id,p.name,$4::int,p.price*$4::int,$5::numeric,p.price*$4::int+$5::numeric
        FROM public.products p
        WHERE p.id=$3 AND p.sku='STG-MERCH-SCHOOL-ARMCHAIR' AND p.status='active' AND p.stock_quantity >= $4
          AND p.price>0 AND p.price*$4::int+$5::numeric<100000000
        ON CONFLICT (id) DO NOTHING RETURNING id
      )
      INSERT INTO codex_staging.audit_events(actor_id,action,subject_id)
      SELECT $2,'merchandise_order_created',id FROM created RETURNING subject_id AS id
    `, [order,actor,productId,quantity,(merchandiseDeliveryFees.tgm_delivery/100).toFixed(2)]);
    if (rows.length) return res.status(201).json(rows[0]);
    const retry = await pool.query(`
      SELECT id FROM codex_staging.merchandise_orders
      WHERE id=$1 AND buyer_id=$2 AND product_id=$3 AND quantity=$4
    `, [order,actor,productId,quantity]);
    if (retry.rows.length) return res.json(retry.rows[0]);
    return error(res,409,'The cart items are unavailable or the checkout request has changed.');
  }));

  router.post('/:id/:action', wrap(async (req,res) => {
    const action = req.params.action;
    const transition = Object.hasOwn(transitions,action) ? transitions[action] : null;
    if (!transition || !id.safeParse(req.params.id).success) return error(res,404,'Merchandise action unavailable.');
    if (req.account.role !== transition.role) return error(res,403,'This action requires the assigned staging role.');
    const input = transition.input.safeParse(req.body);
    if (!input.success) return error(res,400,'Enter the matching synthetic receipt details.');
    const {reference:ref,amount:total} = input.data;
    try {
      const result = await pool.query(`
        WITH updated AS (
          UPDATE codex_staging.merchandise_orders
          SET status=$4,receipt_reference=CASE WHEN $5='receipt' THEN $6 ELSE receipt_reference END
          WHERE id=$1 AND status=$3
            AND ($5<>'receipt' OR buyer_id=$2)
            AND ($5<>'verify' OR (receipt_reference=$6 AND total=$7::numeric))
          RETURNING id,status
        )
        INSERT INTO codex_staging.audit_events(actor_id,action,subject_id)
        SELECT $2,'merchandise_'||$5,id FROM updated RETURNING subject_id
      `, [req.params.id,req.account.id,transition.from,transition.to,action,ref??null,total??null]);
      if (result.rowCount) return res.json({status:transition.to});
    } catch (err) {
      if (err.code !== '23505') throw err;
    }
    return error(res,409,'Order status or receipt details do not match this action.');
  }));
  return router;
}
