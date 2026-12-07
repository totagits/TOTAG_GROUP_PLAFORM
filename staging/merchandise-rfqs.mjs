import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { advanceHandoff, fulfillmentScopes, handoffTransitions } from './merchandise-handoff.mjs';

const uuid = z.string().uuid();
const bodyText = max => z.string().trim().min(1).max(max);
const offers = z.enum(['School benches','School uniforms with embroidery','Custom school website with ERP',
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
};
const rfqColumns = `r.id,r.offer,r.brief,r.created_at,r.assigned_to,s.username AS sales_contact,
  coalesce(v.version,0) AS latest_version,h.id AS handoff_id,h.kind AS handoff_kind,
  h.version AS accepted_version,h.accepted_at,h.fulfillment_status`;
const rfqJoins = `LEFT JOIN codex_staging.accounts s ON s.id=r.assigned_to
  LEFT JOIN LATERAL (SELECT max(version) AS version FROM codex_staging.merchandise_quote_versions WHERE rfq_id=r.id) v ON true
  LEFT JOIN codex_staging.merchandise_quote_handoffs h ON h.rfq_id=r.id`;
const wrap = handler => (req,res,next) => handler(req,res).catch(next);
const deny = (res,status,error) => res.status(status).json({error});

async function audit(db, actor, action, id) {
  await db.query('INSERT INTO codex_staging.audit_events(actor_id,action,subject_id) VALUES($1,$2,$3)',
    [actor,'merchandise_rfq_'+action,id]);
}

function canSee(actor, row) {
  if (actor.role==='employee') return actor.id===row.buyer_id;
  if (actor.role==='merchandise_sales') return !row.assigned_to || row.assigned_to===actor.id;
  if (actor.role==='finance_reviewer') return Boolean(row.handoff_id);
  return actor.role==='staging_admin' || Boolean(fulfillmentScopes[actor.role]?.includes(row.fulfillment_status));
}

export function merchandiseRfqs(pool) {
  const router=Router();
  router.use((req,res,next)=>{
    if (!['employee','merchandise_sales','staging_admin','finance_reviewer'].includes(req.account.role) && !Object.hasOwn(fulfillmentScopes,req.account.role)) {
      return deny(res,403,'This account cannot access Merchandise quote requests.');
    }
    next();
  });

  router.get('/',wrap(async(req,res)=>{
    const actor=req.account;
    const {rows}=await pool.query(`SELECT ${rfqColumns}
      FROM codex_staging.merchandise_rfqs r ${rfqJoins}
      WHERE ($1='employee' AND r.buyer_id=$2)
         OR ($1='merchandise_sales' AND (r.assigned_to IS NULL OR r.assigned_to=$2))
         OR $1='staging_admin' OR ($1='finance_reviewer' AND h.id IS NOT NULL)
         OR h.fulfillment_status=ANY($3::text[])
      ORDER BY CASE WHEN $1='finance_reviewer' AND h.fulfillment_status='awaiting_finance' THEN 0 ELSE 1 END,
        (h.id IS NOT NULL),r.created_at DESC,r.id LIMIT 100`,[actor.role,actor.id,fulfillmentScopes[actor.role]??[]]);
    res.json({role:actor.role,username:actor.username,requests:rows.map(row=>
      actor.role==='finance_reviewer'||fulfillmentScopes[actor.role]?{...row,brief:null}:row)});
  }));

  router.post('/',wrap(async(req,res)=>{
    if(req.account.role!=='employee') return deny(res,403,'Use the customer review account to submit a request.');
    const input=z.object({id:uuid,offer:offers,brief:bodyText(2000)}).strict().safeParse(req.body);
    if(!input.success) return deny(res,400,'Choose an offer and enter your project requirements.');
    const {id,offer,brief}=input.data,actor=req.account.id;
    const result=await pool.query(`WITH created AS (
      INSERT INTO codex_staging.merchandise_rfqs(id,buyer_id,offer,brief) VALUES($1,$2,$3,$4)
      ON CONFLICT(id) DO NOTHING RETURNING id
    ) INSERT INTO codex_staging.audit_events(actor_id,action,subject_id)
      SELECT $2,'merchandise_rfq_created',id FROM created RETURNING subject_id`,[id,actor,offer,brief]);
    if(result.rowCount) return res.status(201).json({id});
    const retry=await pool.query('SELECT id FROM codex_staging.merchandise_rfqs WHERE id=$1 AND buyer_id=$2 AND offer=$3 AND brief=$4',[id,actor,offer,brief]);
    return retry.rowCount?res.json({id}):deny(res,409,'This request could not be saved. Check My Quote Requests.');
  }));

  router.get('/:id',wrap(async(req,res)=>{
    if(!uuid.safeParse(req.params.id).success) return deny(res,404,'Quote request unavailable.');
    const actor=req.account;
    const {rows:[row]}=await pool.query(`SELECT ${rfqColumns},r.buyer_id,h.receipt_reference,h.receipt_amount_cents,h.finance_note
      FROM codex_staging.merchandise_rfqs r ${rfqJoins} WHERE r.id=$1`,[req.params.id]);
    if(!row || !canSee(actor,row)) return deny(res,404,'Quote request unavailable.');
    const participant=(actor.role==='employee' && actor.id===row.buyer_id) ||
      (actor.role==='merchandise_sales' && actor.id===row.assigned_to);
    const messages=participant?await pool.query(`SELECT id,CASE WHEN author_id=$2 THEN 'Customer' ELSE 'Sales' END AS author,
      body,created_at FROM codex_staging.merchandise_rfq_messages WHERE rfq_id=$1 ORDER BY created_at,id`,[row.id,row.buyer_id]):{rows:[]};
    const acceptedOnly=actor.role==='finance_reviewer'||Boolean(fulfillmentScopes[actor.role]);
    const versions=await pool.query(`SELECT version,line_items,total_cents,scope,delivery,payment_terms,
      expires_on::text AS expires_on,issued_at FROM codex_staging.merchandise_quote_versions
      WHERE rfq_id=$1 AND (NOT $2::boolean OR version=$3) ORDER BY version DESC`,[row.id,acceptedOnly,row.accepted_version]);
    const actions=Object.entries(handoffTransitions).filter(([,transition])=>transition.role===actor.role &&
      transition.from.includes(row.fulfillment_status)).map(([name])=>name);
    delete row.buyer_id;
    if(acceptedOnly) row.brief=null;
    if(fulfillmentScopes[actor.role]||actor.role==='merchandise_sales'){
      delete row.receipt_reference;
      delete row.receipt_amount_cents;
      delete row.finance_note;
    }
    res.json({request:row,messages:messages.rows,versions:versions.rows,actions,
      canReply:participant && !row.handoff_id,canIssue:actor.role==='merchandise_sales' && actor.id===row.assigned_to && !row.handoff_id,
      canClaim:actor.role==='merchandise_sales' && !row.assigned_to,
      canAccept:actor.role==='employee' && !row.handoff_id});
  }));

  router.post('/:id/:action',wrap(async(req,res)=>{
    const action=req.params.action;
    const transition=Object.hasOwn(handoffTransitions,action)?handoffTransitions[action]:null;
    const schema=transition?.schema??(Object.hasOwn(schemas,action)?schemas[action]:null);
    if(!schema || !uuid.safeParse(req.params.id).success) return deny(res,404,'Quote action unavailable.');
    const input=schema.safeParse(req.body);
    if(!input.success) return deny(res,400,'Check the details and try again.');
    const actor=req.account,id=req.params.id,data=input.data,db=await pool.connect();
    let committed=false;
    try{
      await db.query('BEGIN');
      const {rows:[row]}=await db.query(`SELECT r.*,h.id AS handoff_id,h.version AS accepted_version,h.fulfillment_status
        FROM codex_staging.merchandise_rfqs r LEFT JOIN codex_staging.merchandise_quote_handoffs h ON h.rfq_id=r.id
        WHERE r.id=$1 FOR UPDATE OF r`,[id]);
      // Read acceptance after acquiring the request lock so concurrent changes see the new handoff.
      if(!row || !canSee(actor,row)) return deny(res,404,'Quote request unavailable.');
      const {rows:[handoff]}=await db.query(`SELECT h.*,v.total_cents FROM codex_staging.merchandise_quote_handoffs h
        JOIN codex_staging.merchandise_quote_versions v ON v.rfq_id=h.rfq_id AND v.version=h.version
        WHERE h.rfq_id=$1`,[id]);
      if(transition){
        const outcome=await advanceHandoff(db,actor,row,handoff,action,transition,data);
        if(outcome.error) return deny(res,outcome.status,outcome.error);
        await audit(db,actor.id,action,id);
        await db.query('COMMIT');
        committed=true;
        return res.json({id:outcome.id});
      }
      const customer=actor.role==='employee' && actor.id===row.buyer_id;
      const sales=actor.role==='merchandise_sales' && actor.id===row.assigned_to;
      if(action==='accept' && customer && handoff?.version===data.version) return res.json({id:handoff.id});
      if(handoff) return deny(res,409,'This request already has an accepted quote.');
      let result={id};
      if(action==='claim'){
        if(actor.role!=='merchandise_sales') return deny(res,403,'Sales access is required.');
        if(sales) return res.json(result);
        await db.query('UPDATE codex_staging.merchandise_rfqs SET assigned_to=$2 WHERE id=$1',[id,actor.id]);
      }else if(action==='reply'){
        if(!customer && !sales) return deny(res,403,'Only the customer and assigned Sales employee can reply.');
        const saved=await db.query(`INSERT INTO codex_staging.merchandise_rfq_messages(id,rfq_id,author_id,body)
          VALUES($1,$2,$3,$4) ON CONFLICT(id) DO NOTHING RETURNING id`,[data.id,id,actor.id,data.body]);
        if(!saved.rowCount) {
          const retry=await db.query('SELECT id FROM codex_staging.merchandise_rfq_messages WHERE id=$1 AND rfq_id=$2 AND author_id=$3 AND body=$4',[data.id,id,actor.id,data.body]);
          return retry.rowCount?res.json(result):deny(res,409,'This reply could not be saved.');
        }
      }else{
        if((action==='issue' && !sales) || (action==='accept' && !customer)) return deny(res,403,'This action requires the assigned role.');
        const {rows:[latest]}=await db.query(`SELECT version,expires_on>=((now() AT TIME ZONE 'UTC')::date) AS valid
          FROM codex_staging.merchandise_quote_versions WHERE rfq_id=$1 ORDER BY version DESC LIMIT 1`,[id]);
        if(action==='issue'){
          if((latest?.version ?? 0)!==data.expectedVersion) return deny(res,409,'A newer quote was issued. Refresh before revising.');
          if(data.expiresOn<new Date().toISOString().slice(0,10)) return deny(res,400,'Choose an expiry date today or later.');
          const total=data.lineItems.reduce((sum,line)=>sum+line.quantity*line.unitCents,0);
          const version=data.expectedVersion+1;
          await db.query(`INSERT INTO codex_staging.merchandise_quote_versions
            (rfq_id,version,line_items,total_cents,scope,delivery,payment_terms,expires_on)
            VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,[id,version,JSON.stringify(data.lineItems),total,data.scope,data.delivery,data.paymentTerms,data.expiresOn]);
          result={id,version};
        }else{
          if(latest?.version!==data.version || !latest.valid) return deny(res,409,'Only the latest unexpired quote can be accepted.');
          result={id:randomUUID()};
          await db.query('INSERT INTO codex_staging.merchandise_quote_handoffs(id,rfq_id,version,kind) VALUES($1,$2,$3,$4)',
            [result.id,id,data.version,row.offer==='Custom school website with ERP'?'project':'order']);
        }
      }
      await audit(db,actor.id,action,id);
      await db.query('COMMIT');
      committed=true;
      res.json(result);
    }finally{
      try{if(!committed) await db.query('ROLLBACK')}finally{db.release()}
    }
  }));

  return router;
}
