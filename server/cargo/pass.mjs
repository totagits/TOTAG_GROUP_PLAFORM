import {randomBytes,randomUUID} from 'node:crypto'
import {apply,balance,day} from './ledger.mjs'

export function issue(event,mode){
 if(event.kind==='Entry')event.pass=mode+randomBytes(24).toString('base64url')
 return event
}
export function publicView(events,key,now=Date.now()){
 if(!/^[ps][\w-]{32}$/.test(key)||typeof key!=='string')return null
 const entry=events.find(e=>e.kind==='Entry'&&e.pass===key)
 if(!entry)return null
 const t=apply(events).tickets[entry.id]
 if(t.exit && now>t.exit+30*day)return null
 const receipts=events.filter(e=>e.kind==='Payment'&&e.id===t.id).map(e=>({at:e.at,amount:e.amount,number:'R-'+t.id+'-'+e.at}))
 return {id:t.id,plate:'•••'+(t.plate.length>3?t.plate.slice(-3):t.plate.slice(-1)),type:t.type,at:t.at,exit:t.exit,rate:t.rate,paid:t.paid,credit:t.credit,...balance(t,now),receipts,practice:key[0]==='p'}
}

export function checkoutEnabled(){
 return process.env.CARGO_PARKING_MODE==='staff'&&process.env.CARGO_PARKING_SOXARA==='enabled'
}
export async function locked(pool,fn){
 const db=await pool.connect()
 try{
  await db.query('BEGIN')
  await db.query('SELECT pg_advisory_xact_lock(7551021)')
  const result=await fn(db)
  await db.query('COMMIT')
  return result
 }catch(e){await db.query('ROLLBACK').catch(()=>{});throw e}
 finally{db.release()}
}
export async function startCheckout(db,view,config,provider){
 const {id,paid,due}=view
 const wallet=config.wallets.cargo
 const orderId='parking-'+id+'-'+paid+'-'+due
 const params=[id,paid,due,wallet,orderId]
 const saved=(await db.query('SELECT * FROM cargo_parking.checkouts WHERE ticket=$1 AND payment IS NULL',[id])).rows[0]
 if(saved){
  if(saved.order_id!==orderId||saved.wallet!==wallet)throw Error('Reconciliation required')
  return provider.soxaraCheckoutUrl(saved.code)
 }
 const link=await provider.createLiveSoxaraLink(config,{subsidiary:'cargo',orderId,title:'TOTAG Bo Waterside '+id,amount:due,currency:'USD',redirectPath:'/cargo/parking/return'})
 await db.query('INSERT INTO cargo_parking.checkouts(ticket,prior_paid,amount,wallet,order_id,link,code,owner_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)',[...params,link.id,link.code,link.ownerId])
 return provider.soxaraCheckoutUrl(link.code)
}
export async function acceptPayment(db,n,provider,config){
 const p=n.payment
 const row=(await db.query('SELECT * FROM cargo_parking.checkouts WHERE link=$1 FOR UPDATE',[p.payment_link_id])).rows[0]
 if(!row)return false
 if(p.status!=='completed')return true
 if(row.payment===p.id)return true
 if(row.payment||p.environment!=='live'||row.wallet!==config.wallets.cargo||p.currency!=='USD'||
 !provider.matchesSoxaraOrderAmount(row.amount,p)||!provider.matchesSoxaraSettlement({walletId:row.wallet,ownerId:row.owner_id},n))throw Error('Review required')
 const events=(await db.query("SELECT event FROM cargo_parking.events WHERE event->>'id'=$1 ORDER BY seq",[row.ticket])).rows.map(r=>r.event)
 const t=apply(events).tickets[row.ticket]
 const at=Date.now()
 if(!t||t.exit||t.paid!==row.prior_paid||balance(t,at).due<row.amount)throw Error('Review required')
 const e={kind:'Payment',at,id:row.ticket,role:'Finance',amount:row.amount,reference:'SOXARA-'+p.id,method:'Soxara'}
 await db.query("INSERT INTO cargo_parking.events(request_id,actor,event) VALUES ($1,'Soxara',$2)",[randomUUID(),e])
 await db.query('UPDATE cargo_parking.checkouts SET payment=$1 WHERE link=$2',[p.id,row.link])
 return true
}
export function mountDigital(app,pool,provider,practice){
 app.get('/cargo/parking/return',(_,res)=>res.set('Cache-Control','no-store').sendFile('parking-test.html',{root:'dist/public'}))
 app.post('/cargo/parking/pass',async(req,res)=>{
  res.set('Cache-Control','no-store')
  if(!req.is('application/json')||req.get('sec-fetch-site')!=='same-origin')return res.sendStatus(403)
  const {key,action,amount}=req.body
  if(typeof key!=='string'||!/^[ps][\w-]{32}$/.test(key))return res.status(404).json({error:'Invalid ticket.'})
  try{
   if(key.startsWith('p')){
    const result=practice(key,action,amount)
    if(result)return res.json(result)
   }else if(process.env.CARGO_PARKING_MODE==='staff'){
    const config=checkoutEnabled()&&provider.merchantCredentials()
    const result=await locked(pool,async db=>{
     const data=await db.query("SELECT event FROM cargo_parking.events WHERE event->>'id'=(SELECT event->>'id' FROM cargo_parking.events WHERE event->>'pass'=$1) ORDER BY seq",[key])
     const view=publicView(data.rows.map(r=>r.event),key)
     if(!view)return null
     view.online=!!config?.wallets?.cargo
     if(action==='pay'&&view.online&&view.due>0&&!view.exit&&amount===view.due)view.checkout=await startCheckout(db,view,config,provider)
     return view
    })
    if(result)return res.json(result)
   }
   return res.status(404).json({error:'Ticket unavailable or expired. Ask the gate attendant.'})
  }catch{return res.status(503).json({error:'Check the current balance with Finance before retrying.'})}
 })
}
