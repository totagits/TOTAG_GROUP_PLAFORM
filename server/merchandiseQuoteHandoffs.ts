import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import { pool } from './db';
import { archiveAcceptedQuotation } from './merchandiseAcceptedQuotation';

const salesRoles = ['general_manager', 'sales_team'];
const fulfillmentRoles = ['warehouse_staff', 'delivery_staff', 'inventory_manager', 'logistics_manager'];
export const quoteHandoffRoles = [...salesRoles, 'finance_hr', ...fulfillmentRoles];
const stages = ['accepted', 'finance', 'fulfillment', 'completed'] as const;
type Stage = typeof stages[number];
type Staff = { id: number; role: string };
type Handoff = { id: string; handoff_id: string; assigned_to: number | null; stage: Stage };
const uuid = z.string().uuid();
const fail = (res: Response, status: number, error: string) => res.status(status).json({ error });
const run = (handler: (req: Request, res: Response) => Promise<unknown>) =>
  (req: Request, res: Response, next: NextFunction) => { void handler(req, res).catch(next); };
const staff = (res: Response): Staff => ({ id: res.locals.operationsStaffId, role: res.locals.operationsStaffRole });
const coordinator = (actor: Staff) => salesRoles.includes(actor.role);
const visibleStages = (actor: Staff): readonly Stage[] =>
  coordinator(actor) ? stages : actor.role === 'finance_hr' ? ['finance', 'fulfillment', 'completed'] : ['fulfillment', 'completed'];
const nextStage = (actor: Staff, record: Handoff): Stage | null => {
  if (record.stage === 'accepted' && (actor.role === 'general_manager' || actor.role === 'sales_team' && actor.id === record.assigned_to)) return 'finance';
  if (record.stage === 'finance' && actor.role === 'finance_hr') return 'fulfillment';
  if (record.stage === 'fulfillment' && ['delivery_staff', 'logistics_manager'].includes(actor.role)) return 'completed';
  return null;
};
const joinStage = `LEFT JOIN LATERAL (
  SELECT stage FROM public.merchandise_handoff_activity
  WHERE handoff_id=h.id AND stage IS NOT NULL ORDER BY id DESC LIMIT 1
) last_stage ON true`;
const currentStage = "coalesce(last_stage.stage,'accepted')";
const eligibleSales = `FROM public.users u
  LEFT JOIN public.operations_identity_links link ON link.user_id=u.id
  LEFT JOIN public.catering_staff source ON source.id=link.catering_staff_id
  WHERE u.is_active AND regexp_replace(lower(trim(u.role)),'[[:space:]-]+','_','g')='sales_team'
    AND regexp_replace(lower(trim(u.department)),'[[:space:]-]+','_','g') IN ('tgm','merchandise','general_merchandise')
    AND (link.user_id IS NULL OR link.subsidiary='merchandise' AND source.is_active)`;
const staffName = (alias: string) => `coalesce(nullif(trim(concat_ws(' ',${alias}.first_name,${alias}.last_name)),''),${alias}.username)`;

let activityReady: Promise<void> | undefined;

async function installActivityTable() {
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    await db.query('SET LOCAL lock_timeout TO 5000');
    await db.query('SELECT pg_advisory_xact_lock(841972135)');
    const { rows: [schema] } = await db.query<{ installed: boolean }>(
      "SELECT to_regclass('public.merchandise_handoff_activity') IS NOT NULL AS installed");
    if (!schema.installed) {
      await db.query(`CREATE TABLE public.merchandise_handoff_activity (
        id serial PRIMARY KEY,
        handoff_id uuid NOT NULL REFERENCES public.merchandise_quote_handoffs(id),
        actor_id integer NOT NULL REFERENCES public.users(id),
        stage text,
        previous_assignee integer REFERENCES public.users(id),
        next_assignee integer REFERENCES public.users(id),
        created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE INDEX merchandise_handoff_activity_history_idx ON public.merchandise_handoff_activity (handoff_id,id)`);
    }
    await db.query('COMMIT');
  } catch (error) {
    await db.query('ROLLBACK');
    throw error;
  } finally {
    db.release();
  }
}

function ensureActivityTable() {
  activityReady ??= installActivityTable().catch(error => {
    activityReady = undefined;
    throw error;
  });
  return activityReady;
}

export function acceptedMerchandiseQuotations() {
  const router = Router();
  router.use((_req, _res, next) => { void ensureActivityTable().then(() => next(), next); });
  router.get('/', run(async (req, res) => {
    const actor = staff(res);
    const query = z.object({ q: z.string().trim().max(100).optional() }).strict().safeParse(req.query);
    if (!query.success) return fail(res,400,'Enter up to 100 characters to search.');
    const { rows } = await pool.query(`SELECT r.id,r.offer,h.id AS handoff_id,h.accepted_at,d.quotation_number,
      ${currentStage} AS stage, ${staffName('s')} AS assignee
      FROM public.merchandise_quote_handoffs h JOIN public.merchandise_rfqs r ON r.id=h.rfq_id
      LEFT JOIN public.merchandise_accepted_quotations d ON d.handoff_id=h.id
      LEFT JOIN public.users s ON s.id=r.assigned_to ${joinStage}
      WHERE ${currentStage}=ANY($1::text[])
        AND ($2='' OR strpos(lower(concat_ws(' ',r.offer,d.quotation_number,h.id)),lower($2))>0)
      ORDER BY h.accepted_at DESC,h.id LIMIT 100`, [visibleStages(actor),query.data.q ?? '']);
    res.json({ records: rows });
  }));

  router.get('/:id', run(async (req, res) => {
    if (!uuid.safeParse(req.params.id).success) return fail(res,404,'Accepted quotation unavailable.');
    const actor = staff(res);
    const { rows: [record] } = await pool.query<Handoff & {
      offer: string; quotation_number: string | null; handoff_kind: string; accepted_version: number;
      accepted_at: Date; assignee: string | null; total_cents: string; payment_terms: string; scope: string;
      delivery: string; line_items: {description: string; quantity: number; unitCents: number}[];
    }>(`SELECT r.id,r.offer,r.assigned_to,h.id AS handoff_id,h.kind AS handoff_kind,h.version AS accepted_version,
      h.accepted_at,d.quotation_number,${currentStage} AS stage,${staffName('s')} AS assignee,
      v.total_cents,v.payment_terms,v.scope,v.delivery,v.line_items
      FROM public.merchandise_quote_handoffs h JOIN public.merchandise_rfqs r ON r.id=h.rfq_id
      JOIN public.merchandise_quote_versions v ON v.rfq_id=h.rfq_id AND v.version=h.version
      LEFT JOIN public.merchandise_accepted_quotations d ON d.handoff_id=h.id
      LEFT JOIN public.users s ON s.id=r.assigned_to ${joinStage}
      WHERE r.id=$1 AND ${currentStage}=ANY($2::text[])`, [req.params.id,visibleStages(actor)]);
    if (!record) return fail(res,404,'Accepted quotation unavailable.');
    const sales = coordinator(actor);
    const canReassign = actor.role === 'general_manager' && record.stage !== 'completed';
    const [history, assignees] = await Promise.all([
      sales ? pool.query(`SELECT e.id,e.stage,e.created_at,${staffName('a')} AS actor,
        ${staffName('previous_staff')} AS previous,${staffName('new_staff')} AS assignee
        FROM public.merchandise_handoff_activity e JOIN public.users a ON a.id=e.actor_id
        LEFT JOIN public.users previous_staff ON previous_staff.id=e.previous_assignee
        LEFT JOIN public.users new_staff ON new_staff.id=e.next_assignee
        WHERE e.handoff_id=$1 ORDER BY e.id DESC`, [record.handoff_id]) : { rows: [] },
      canReassign ? pool.query(`SELECT u.id,${staffName('u')} AS name ${eligibleSales} ORDER BY name,u.id`) : { rows: [] },
    ]);
    const { total_cents,payment_terms,scope,delivery,line_items,...summary } = record;
    res.json({ record: summary, nextStage: nextStage(actor,record), canDownload: sales && Boolean(record.quotation_number),
      canArchive: sales && !record.quotation_number && (actor.role === 'general_manager' || actor.id === record.assigned_to),
      canOpenConversation: sales && actor.id === record.assigned_to,
      canReassign, history: history.rows, assignees: assignees.rows,
      finance: sales || actor.role === 'finance_hr' ? { total_cents,payment_terms } : null,
      fulfillment: sales || fulfillmentRoles.includes(actor.role) ? { scope,delivery,items:line_items.map(({description,quantity}) => ({description,quantity})) } : null,
    });
  }));

  router.get('/:id/quotation.pdf', run(async (req, res) => {
    if (!coordinator(staff(res)) || !uuid.safeParse(req.params.id).success) return fail(res,404,'Accepted quotation unavailable.');
    const { rows: [document] } = await pool.query(`SELECT d.quotation_number,d.pdf
      FROM public.merchandise_quote_handoffs h JOIN public.merchandise_accepted_quotations d ON d.handoff_id=h.id
      WHERE h.rfq_id=$1`, [req.params.id]);
    if (!document) return fail(res,404,'Accepted quotation unavailable.');
    res.set('X-Content-Type-Options','nosniff').type('application/pdf').attachment(document.quotation_number + '.pdf').send(document.pdf);
  }));

  const change = z.discriminatedUnion('action', [
    z.object({ action:z.literal('archive') }).strict(),
    z.object({ action:z.literal('assign'), assignee:z.number().int().positive(), expectedAssignee:z.number().int().positive().nullable() }).strict(),
    z.object({ action:z.literal('advance'), stage:z.enum(stages) }).strict(),
  ]);
  router.post('/:id', run(async (req, res) => {
    const actor = staff(res);
    const input = change.safeParse(req.body);
    if (!uuid.safeParse(req.params.id).success) return fail(res,404,'Accepted quotation unavailable.');
    if (!input.success) return fail(res,400,'Check the handoff details.');
    const data = input.data;
    const db = await pool.connect();
    let committed = false;
    try {
      await db.query('BEGIN');
      const locked = await db.query('SELECT id FROM public.merchandise_rfqs WHERE id=$1 FOR UPDATE',[req.params.id]);
      if (!locked.rowCount) return fail(res,404,'Accepted quotation unavailable.');
      const { rows: [record] } = await db.query<Handoff>(`SELECT h.rfq_id AS id,h.id AS handoff_id,r.assigned_to,${currentStage} AS stage
        FROM public.merchandise_quote_handoffs h JOIN public.merchandise_rfqs r ON r.id=h.rfq_id ${joinStage}
        WHERE r.id=$1`, [req.params.id]);
      if (!record || !visibleStages(actor).includes(record.stage)) return fail(res,404,'Accepted quotation unavailable.');

      if (data.action === 'archive') {
        if (!coordinator(actor) || actor.role !== 'general_manager' && actor.id !== record.assigned_to) return fail(res,403,'Sales assignment is required.');
        await archiveAcceptedQuotation(db,record.handoff_id);
      } else if (data.action === 'assign') {
        if (actor.role !== 'general_manager') return fail(res,403,'General Manager access is required.');
        if (record.stage === 'completed') return fail(res,409,'This handoff is complete.');
        if (record.assigned_to === data.assignee) return res.json({ success:true });
        if (record.assigned_to !== data.expectedAssignee) return fail(res,409,'The assignment changed. Refresh before reassigning.');
        const target = await db.query(`SELECT u.id ${eligibleSales} AND u.id=$1`,[data.assignee]);
        if (!target.rowCount) return fail(res,400,'Choose an active Merchandise Sales representative.');
        await archiveAcceptedQuotation(db,record.handoff_id);
        await db.query('UPDATE public.merchandise_rfqs SET assigned_to=$2 WHERE id=$1',[record.id,data.assignee]);
        await db.query(`INSERT INTO public.merchandise_handoff_activity(handoff_id,actor_id,previous_assignee,next_assignee)
          VALUES($1,$2,$3,$4)`,[record.handoff_id,actor.id,record.assigned_to,data.assignee]);
      } else {
        if (nextStage(actor,record) !== data.stage) return fail(res,409,'This handoff cannot move to that stage from your workspace.');
        await db.query('INSERT INTO public.merchandise_handoff_activity(handoff_id,actor_id,stage) VALUES($1,$2,$3)',
          [record.handoff_id,actor.id,data.stage]);
      }
      await db.query('COMMIT');
      committed = true;
      res.json({ success:true });
    } finally {
      try { if (!committed) await db.query('ROLLBACK'); } finally { db.release(); }
    }
  }));
  return router;
}
