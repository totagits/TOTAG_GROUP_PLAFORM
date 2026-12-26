import {issue,checkoutEnabled} from './pass.mjs'
import {record,apply} from './ledger.mjs'
import {roles} from './rooms.mjs'
const access = new Map(Object.keys(roles).map(r=>['parking_'+r.toLowerCase(),r]))
export function staffEvent(events,input,role,capacity,now=Date.now()){
  if(!roles[role]?.includes(input.kind))throw Error('This action belongs to another workspace.')
  const e=record(events,input,role,now,capacity)
  if(e.kind==='Payment'){
    const ref=String(input.reference||'').trim().toUpperCase()
    if(!/^[A-Z0-9][A-Z0-9-]{5,39}$/.test(ref)||ref.startsWith('TEST-')||input.confirmed!==true)
      throw Error('Verify receipt in the company account and enter the transaction reference.')
    if(events.some(a=>a.reference===ref))throw Error('Reference already recorded.')
    e.reference=ref
    e.method='Manual verification'
  }
  return issue(e,"s")
}
export function mountStaffParking(app,pool,guard){
  const capacity=Number(process.env.CARGO_PARKING_BAYS)
  const enabled=process.env.CARGO_PARKING_MODE==='staff'&&Number.isInteger(capacity)&&capacity>0&&capacity<=500
  app.get('/cargo/parking/status',(_,res)=>res.set('Cache-Control','no-store').json({enabled}))
  if(!enabled)return
  app.post('/cargo/parking/ledger',guard,async(req,res)=>{
    const actor=String(res.locals.operationsStaffId)
    const role=access.get(res.locals.operationsStaffRole)
    if(!role||!req.is('application/json'))return res.sendStatus(403)
    const db=await pool.connect().catch(()=>null)
    if(!db)return res.status(503).json({error:'Database connection unavailable.'})
    try{
      await db.query('BEGIN')
      await db.query('SELECT pg_advisory_xact_lock(7551021)')
      const {action,version,requestId,since=0,photoId}=req.body
      if(photoId){
        const {rows}=await db.query("SELECT photo FROM cargo_parking.events WHERE event->>'kind'=$2 AND event->>'id'=$1",[photoId,req.body.departure?'Exit':'Entry'])
        await db.query('COMMIT')
        return res.json({photo:rows[0]?.photo||''})
      }
      const {rows}=await db.query('SELECT actor,request_id,event FROM cargo_parking.events ORDER BY seq')
      const events=rows.map(r=>({...r.event,actor:r.actor}))
      if(action){
        if(!/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(requestId))throw Error('Invalid request')
        const retry=rows.some(r=>r.request_id===requestId&&r.actor===actor)
        if(!retry){
          if(version!==events.length){
            await db.query('ROLLBACK')
            return res.status(409).json({error:'Ledger changed. Refresh and review your changes.'})
          }
          if(checkoutEnabled()&&['Payment','Credit'].includes(action.kind)){
            const pending=await db.query('SELECT 1 FROM cargo_parking.checkouts WHERE ticket=$1 AND payment IS NULL',[action.id])
            if(pending.rowCount){await db.query('ROLLBACK');return res.status(409).json({error:'Open checkout. Reconcile with Finance before adjusting or taking payment.'})}
          }
          let entry
          try{entry=staffEvent(events,action,role,capacity)}
          catch(err){await db.query('ROLLBACK');return res.status(400).json({error:err.message})}
          const {photo,...event}=entry
          if(photo)event.hasPhoto=true
          await db.query('INSERT INTO cargo_parking.events(request_id,actor,event,photo) VALUES ($1,$2,$3,$4)',[requestId,actor,event,photo||null])
          events.push({...event,actor})
        }
      }
      await db.query('COMMIT')
      const offset=Number.isInteger(since)&&since>=0&&since<=events.length?since:0
      res.json({role,rates:apply(events).rates,capacity,now:Date.now(),events:events.slice(offset),offset})
    }catch(err){
      await db.query('ROLLBACK').catch(()=>{})
      res.status(503).json({error:'Unable to confirm the transaction. Refresh before retrying.'})
    }finally{db.release()}
  })
}

