import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { Router, type Express, type NextFunction, type Request, type Response } from 'express';
import { pool } from './db';
import { customerAccountsEnabled, quoteBuyerId, readCustomerAccount } from './customerAccounts';
import { archiveAcceptedQuotation } from './merchandiseAcceptedQuotation';
import { acceptedMerchandiseQuotations, quoteHandoffRoles } from './merchandiseQuoteHandoffs';
import { rejectOrigin, requireOperationsAccess } from './operationsSessions';
import { z } from 'zod';

const uuid = z.string().uuid();
const bodyText = (max: number) => z.string().trim().min(1).max(max);
const offers = z.enum(['Locally made school armchair','School benches','School uniforms with embroidery','Custom school website with ERP',
  'Solar water pumps','Dryers','Solar systems']);
const schemas = {
  claim: z.object({}).strict(),
  reply: z.object({id:uuid, body:bodyText(4000)}).strict(),
  issue: z.object({
    expectedVersion:z.number().int().min(0),
    lineItems:z.array(z.object({
      description:bodyText(240),
      quantity:z.number().int().min(1).max(10000),
      unitCents:z.number().int().min(1).max(100000000),
    }).strict()).min(1).max(30),
    scope:bodyText(4000), delivery:bodyText(1000), paymentTerms:bodyText(1000),
    expiresOn:z.string().date(),
  }).strict(),
  accept:z.object({version:z.number().int().min(1)}).strict(),
  archive:z.object({}).strict(),
};
const rfqColumns = `r.id,r.offer,r.brief,r.created_at,r.assigned_to,NULLIF(trim(concat_ws(' ',s.first_name,s.last_name)), '') AS sales_contact,
  coalesce(v.version,0) AS latest_version,h.id AS handoff_id,h.kind AS handoff_kind,
  h.version AS accepted_version,h.accepted_at,d.quotation_number`;
const rfqJoins = `LEFT JOIN public.users s ON s.id=r.assigned_to
  LEFT JOIN LATERAL (SELECT max(version) AS version FROM public.merchandise_quote_versions WHERE rfq_id=r.id) v ON true
  LEFT JOIN public.merchandise_quote_handoffs h ON h.rfq_id=r.id
  LEFT JOIN public.merchandise_accepted_quotations d ON d.handoff_id=h.id`;
const wrap = (handler: (req: Request, res: Response) => Promise<unknown>) =>
  (req: Request, res: Response, next: NextFunction) => { void handler(req, res).catch(next); };
const deny = (res: Response, status: number, error: string) => res.status(status).json({error});

async function audit(db: Awaited<ReturnType<typeof pool.connect>>, actor: string, action: string, id: string) {
  await db.query('INSERT INTO public.merchandise_rfq_audit(actor_id,action,subject_id) VALUES($1,$2,$3)',
    [actor,'merchandise_rfq_'+action,id]);
}

type Actor = { role: 'customer'; id: string } | { role: 'merchandise_sales'; id: number };

function canSee(actor: Actor, row: { buyer_id: string; assigned_to: number | null }) {
  return actor.role === 'customer' ? actor.id === row.buyer_id : row.assigned_to === null || actor.id === row.assigned_to;
}

function isParticipant(actor: Actor, row: { buyer_id: string; assigned_to: number | null }) {
  return actor.role === 'customer' ? actor.id === row.buyer_id : actor.id === row.assigned_to;
}

function auditIdentity(actor: Actor) {
  return actor.role === 'customer' ? `customer:${actor.id}` : `staff:${actor.id}`;
}

const secure = process.env.NODE_ENV === 'production';
const cookieName = secure ? '__Host-totag-quote' : 'totag-quote';
const cookieOptions = { httpOnly: true, secure, sameSite: 'strict' as const, path: '/', maxAge: 90 * 24 * 3600 * 1000 };

function customerIdentity(req: Request) {
  const entry = req.get('cookie')?.split(';').map(part => part.trim()).find(part => part.startsWith(cookieName + '='));
  const token = entry?.slice(cookieName.length + 1);
  return token && /^[A-Za-z0-9_-]{43}$/.test(token) ? createHash('sha256').update(token).digest('hex') : null;
}

function merchandiseRfqs() {
  const router = Router();
  router.get('/',wrap(async(req,res)=>{
    const actor=(res.locals.rfqActor as Actor);
    const {rows}=await pool.query(`SELECT ${rfqColumns}
      FROM public.merchandise_rfqs r ${rfqJoins}
      WHERE ($1='customer' AND r.buyer_id=$2::text)
         OR ($1='merchandise_sales' AND (r.assigned_to IS NULL OR r.assigned_to::text=$2::text))
      ORDER BY (h.id IS NOT NULL),r.created_at DESC,r.id LIMIT 100`,[actor.role,String(actor.id)]);
    res.json({role:actor.role,requests:rows});
  }));

  router.post('/',wrap(async(req,res)=>{
    if((res.locals.rfqActor as Actor).role!=='customer') return deny(res,403,'Use the customer storefront to submit a quote request.');
    const input=z.union([
      z.object({id:uuid,offer:offers,brief:bodyText(2000)}).strict(),
      z.object({id:uuid,productId:z.number().int().min(1).max(2147483647),brief:bodyText(2000)}).strict(),
    ]).safeParse(req.body);
    if(!input.success) return deny(res,400,'Choose an offer and enter your project requirements.');
    const {id,brief}=input.data,actor=(res.locals.rfqActor as Actor).id;
    const offer='offer' in input.data ? input.data.offer : (await pool.query<{name:string}>(
      "SELECT name FROM public.products WHERE id=$1 AND status='quote_only'",[input.data.productId])).rows[0]?.name;
    if (!offer) return deny(res,400,'This product is unavailable for quotations.');
    const result=await pool.query(`WITH created AS (
      INSERT INTO public.merchandise_rfqs(id,buyer_id,offer,brief)
      SELECT $1,$2,$3,$4 WHERE (
        SELECT count(*) FROM public.merchandise_rfqs
        WHERE buyer_id=$2 AND created_at > now() - interval '1 hour'
      ) < 15
      ON CONFLICT(id) DO NOTHING RETURNING id
    ) INSERT INTO public.merchandise_rfq_audit(actor_id,action,subject_id)
      SELECT 'customer:' || $2,'merchandise_rfq_created',id FROM created RETURNING subject_id`,[id,actor,offer,brief]);
    if(result.rowCount) return res.status(201).json({id});
    const retry=await pool.query('SELECT id FROM public.merchandise_rfqs WHERE id=$1 AND buyer_id=$2 AND offer=$3 AND brief=$4',[id,actor,offer,brief]);
    return retry.rowCount?res.json({id}):deny(res,409,'This request could not be saved. Check My Quote Requests.');
  }));

  router.get('/:id',wrap(async(req,res)=>{
    if(!uuid.safeParse(req.params.id).success) return deny(res,404,'Quote request unavailable.');
    const actor=(res.locals.rfqActor as Actor);
    const {rows:[row]}=await pool.query(`SELECT ${rfqColumns},r.buyer_id
      FROM public.merchandise_rfqs r ${rfqJoins} WHERE r.id=$1`,[req.params.id]);
    if(!row || !canSee(actor,row)) return deny(res,404,'Quote request unavailable.');
    const participant=isParticipant(actor,row);
    const messages=participant?await pool.query(`SELECT id,CASE WHEN author_id LIKE 'customer:%' THEN 'Customer' ELSE 'Sales' END AS author,
      body,created_at FROM public.merchandise_rfq_messages WHERE rfq_id=$1 ORDER BY created_at,id`,[row.id]):{rows:[]};
    const versions=await pool.query(`SELECT version,line_items,total_cents,scope,delivery,payment_terms,
      expires_on::text AS expires_on,issued_at FROM public.merchandise_quote_versions
      WHERE rfq_id=$1 ORDER BY version DESC`,[row.id]);
    delete row.buyer_id;
    res.json({request:row,messages:messages.rows,versions:versions.rows,
      canReply:participant,canIssue:actor.role==='merchandise_sales' && actor.id===row.assigned_to && !row.handoff_id,
      canClaim:actor.role==='merchandise_sales' && !row.assigned_to,
      canArchive:participant && Boolean(row.handoff_id) && !row.quotation_number,
      canAccept:actor.role==='customer' && !row.handoff_id});
  }));

  router.get('/:id/accepted-quotation.pdf',wrap(async(req,res)=>{
    if (!uuid.safeParse(req.params.id).success) return deny(res,404,'Accepted quotation unavailable.');
    const actor = res.locals.rfqActor as Actor;
    const { rows: [document] } = await pool.query(`SELECT r.buyer_id,r.assigned_to,d.quotation_number,d.pdf
      FROM public.merchandise_rfqs r JOIN public.merchandise_quote_handoffs h ON h.rfq_id=r.id
      JOIN public.merchandise_accepted_quotations d ON d.handoff_id=h.id WHERE r.id=$1`, [req.params.id]);
    if (!document || !isParticipant(actor,document)) return deny(res,404,'Accepted quotation unavailable.');
    res.set('X-Content-Type-Options', 'nosniff').type('application/pdf')
      .attachment(document.quotation_number + '.pdf').send(document.pdf);
  }));

  router.post('/:id/:action',wrap(async(req,res)=>{
    const action=req.params.action,schema=Object.hasOwn(schemas,action)?schemas[action as keyof typeof schemas]:null;
    if(!schema || !uuid.safeParse(req.params.id).success) return deny(res,404,'Quote action unavailable.');
    const input=schema.safeParse(req.body);
    if(!input.success) return deny(res,400,'Check the details and try again.');
    const actor=(res.locals.rfqActor as Actor),id=req.params.id,data=input.data as any,db=await pool.connect();
    let committed=false;
    try{
      await db.query('BEGIN');
      const {rows:[row]}=await db.query(`SELECT r.*,h.id AS handoff_id,h.version AS accepted_version
        FROM public.merchandise_rfqs r LEFT JOIN public.merchandise_quote_handoffs h ON h.rfq_id=r.id
        WHERE r.id=$1 FOR UPDATE OF r`,[id]);
      // Read acceptance after acquiring the request lock so concurrent changes see the new handoff.
      if(!row || !canSee(actor,row)) return deny(res,404,'Quote request unavailable.');
      const {rows:[handoff]}=await db.query('SELECT id,version FROM public.merchandise_quote_handoffs WHERE rfq_id=$1',[id]);
      const customer=actor.role==='customer' && actor.id===row.buyer_id;
      const sales=actor.role==='merchandise_sales' && actor.id===row.assigned_to;
      if(action==='accept' && customer && handoff?.version===data.version) return res.json({id:handoff.id});
      if (action === 'archive') {
        if (!handoff || !isParticipant(actor,row)) return deny(res,404,'Accepted quotation unavailable.');
        const quotationNumber = await archiveAcceptedQuotation(db,handoff.id);
        await db.query('COMMIT');
        committed=true;
        return res.json({ id:handoff.id, quotationNumber });
      }
      if(handoff && action!=='reply') return deny(res,409,'This request already has an accepted quote.');
      let result: { id: string; version?: number } = {id};
      if(action==='claim'){
        if(actor.role!=='merchandise_sales') return deny(res,403,'Sales access is required.');
        if(sales) return res.json(result);
        await db.query('UPDATE public.merchandise_rfqs SET assigned_to=$2 WHERE id=$1',[id,actor.id]);
      }else if(action==='reply'){
        if(!customer && !sales) return deny(res,403,'Only the customer and assigned Sales employee can reply.');
        const saved=await db.query(`INSERT INTO public.merchandise_rfq_messages(id,rfq_id,author_id,body)
          VALUES($1,$2,$3,$4) ON CONFLICT(id) DO NOTHING RETURNING id`,[data.id,id,auditIdentity(actor),data.body]);
        if(!saved.rowCount) {
          const retry=await db.query('SELECT id FROM public.merchandise_rfq_messages WHERE id=$1 AND rfq_id=$2 AND author_id=$3 AND body=$4',[data.id,id,auditIdentity(actor),data.body]);
          return retry.rowCount?res.json(result):deny(res,409,'This reply could not be saved.');
        }
      }else{
        if((action==='issue' && !sales) || (action==='accept' && !customer)) return deny(res,403,'This action requires the assigned role.');
        const {rows:[latest]}=await db.query(`SELECT version,expires_on>=((now() AT TIME ZONE 'UTC')::date) AS valid
          FROM public.merchandise_quote_versions WHERE rfq_id=$1 ORDER BY version DESC LIMIT 1`,[id]);
        if(action==='issue'){
          if((latest?.version ?? 0)!==data.expectedVersion) return deny(res,409,'A newer quote was issued. Refresh before revising.');
          if(data.expiresOn<new Date().toISOString().slice(0,10)) return deny(res,400,'Choose an expiry date today or later.');
          const total=data.lineItems.reduce((sum: number,line: { quantity: number; unitCents: number })=>sum+line.quantity*line.unitCents,0);
          const version=data.expectedVersion+1;
          await db.query(`INSERT INTO public.merchandise_quote_versions
            (rfq_id,version,line_items,total_cents,scope,delivery,payment_terms,expires_on)
            VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,[id,version,JSON.stringify(data.lineItems),total,data.scope,data.delivery,data.paymentTerms,data.expiresOn]);
          result={id,version};
        }else{
          if(latest?.version!==data.version || !latest.valid) return deny(res,409,'Only the latest unexpired quote can be accepted.');
          result={id:randomUUID()};
          await db.query('INSERT INTO public.merchandise_quote_handoffs(id,rfq_id,version,kind) VALUES($1,$2,$3,$4)',
            [result.id,id,data.version,row.offer==='Custom school website with ERP'?'project':'order']);
          await archiveAcceptedQuotation(db,result.id);
          if (row.buyer_id.startsWith('account:')) {
            await db.query(`INSERT INTO public.merchandise_quote_notifications(event_key,account_id,rfq_id,kind)
              VALUES($1,$2,$3,'accepted')`, [`${id}:accepted`, row.buyer_id.slice('account:'.length), id]);
          }
        }
      }
      await audit(db,auditIdentity(actor),action,id);
      if (sales && (action === 'reply' || action === 'issue') && row.buyer_id.startsWith('account:')) {
        const event = action === 'reply' ? data.id : result.version;
        await db.query(`INSERT INTO public.merchandise_quote_notifications(event_key,account_id,rfq_id,kind)
          VALUES($1,$2,$3,$4) ON CONFLICT(event_key) DO NOTHING`,
          [`${id}:${action}:${event}`, row.buyer_id.slice('account:'.length), id, action]);
      }
      await db.query('COMMIT');
      committed=true;
      res.json(result);
    }finally{
      try{if(!committed) await db.query('ROLLBACK')}finally{db.release()}
    }
  }));

  return router;
}

export function registerMerchandiseRfqs(app: Express) {
  const base = '/api/tgm/quote-requests';
  app.use(base, (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (rejectOrigin(req, res)) return;
    next();
  });
  app.post(base + '/customer/session', (req, res) => {
    if (customerAccountsEnabled()) return deny(res, 401, 'Sign in to request a quote.');
    if (!customerIdentity(req)) res.cookie(cookieName, randomBytes(32).toString('base64url'), cookieOptions);
    res.sendStatus(204);
  });
  app.get(base + '/customer/legacy', wrap(async (req, res) => {
    const account = await readCustomerAccount(req);
    const originalBuyer = customerIdentity(req);
    if (!account) return deny(res, 401, 'Sign in to link previous quote requests.');
    if (!originalBuyer) return res.json({ available: false });
    const result = await pool.query('SELECT 1 FROM public.merchandise_rfqs WHERE buyer_id=$1 LIMIT 1', [originalBuyer]);
    res.json({ available: !!result.rowCount });
  }));
  app.post(base + '/customer/legacy', wrap(async (req, res) => {
    const account = await readCustomerAccount(req);
    const originalBuyer = customerIdentity(req);
    if (!account) return deny(res, 401, 'Sign in to link previous quote requests.');
    if (!originalBuyer) return res.json({ linked: 0 });
    const buyer = quoteBuyerId(account.id);
    const result = await pool.query(`WITH moved AS (
      UPDATE public.merchandise_rfqs SET buyer_id=$2 WHERE buyer_id=$1 RETURNING id
    ) INSERT INTO public.merchandise_rfq_audit(actor_id,action,subject_id)
      SELECT 'customer:' || $2,'merchandise_rfq_linked_to_account',id FROM moved`, [originalBuyer, buyer]);
    res.clearCookie(cookieName, { httpOnly: true, secure, sameSite: 'strict', path: '/' });
    res.json({ linked: result.rowCount });
  }));
  app.use(base + '/customer', (req, res, next) => { void (async () => {
    const account = await readCustomerAccount(req);
    const id = account ? quoteBuyerId(account.id) : customerAccountsEnabled() ? null : customerIdentity(req);
    if (!id) {
      if (customerAccountsEnabled()) return deny(res, 401, 'Sign in to view or submit quote requests.');
      if (req.method === 'GET' && req.path === '/') return res.json({ role: 'customer', requests: [] });
      return deny(res, 401, 'Open this quote in the browser where you requested it.');
    }
    res.locals.rfqActor = { id, role: 'customer' };
    next();
  })().catch(next); }, merchandiseRfqs());
  app.use(base + '/staff/accepted', requireOperationsAccess('merchandise', quoteHandoffRoles), acceptedMerchandiseQuotations());
  app.use(base + '/staff', requireOperationsAccess('merchandise', ['general_manager', 'sales_team']), (_req, res, next) => {
    res.locals.rfqActor = { id: res.locals.operationsStaffId, role: 'merchandise_sales' };
    next();
  }, merchandiseRfqs());
  app.use(base, (error: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) return next(error);
    console.error('Merchandise quote workflow unavailable', error instanceof Error ? error.name : 'Unknown error');
    res.status(503).json({ error: 'The quote service is temporarily unavailable.' });
  });
}
