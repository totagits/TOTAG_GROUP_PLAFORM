import assert from 'node:assert/strict'
import {practicePass,training} from './rooms.mjs'
import {publicView,acceptPayment,startCheckout,issue} from './pass.mjs'
import {day} from './ledger.mjs'
const room=training({start:true})
const t=room.events[0],key=t.pass
assert.equal(key.length,33)
assert.equal(practicePass(room.code),null)
assert.equal(practicePass(t.id),null)
const view=practicePass(key)
assert.notEqual(view.plate,t.plate)
assert.equal(view.due,900)
assert.equal(practicePass(key,'pay',1).paid,0)
assert.equal(practicePass(key,'pay',900).paid,900)
assert.equal(practicePass(key,'pay',900).receipts.length,1)
assert.equal(practicePass(key,'view',0,room.until),null)
const v=training({code:room.codes.Security,version:5,action:{kind:'Exit',id:t.id,photo:'data:image/jpeg;base64,YQ=='}})
assert.equal(v.events.at(-1).kind,'Exit')
assert.ok(v.events.at(-1).photo)
assert.ok(!JSON.stringify(practicePass(key)).includes('base64'))
assert.equal(publicView(v.events,key,Date.now()+31*day),null)
const cfg={wallets:{cargo:'cargo-wallet'}}
const provider={
 async createLiveSoxaraLink(c,p){
  assert.equal(p.subsidiary,'cargo')
  assert.equal(p.currency,'USD')
  assert.equal(p.amount,900)
  return {code:'PL-test',id:'link',ownerId:'account'}
 },
 soxaraCheckoutUrl:code=>'https://checkout.soxara.com/'+code,
 matchesSoxaraOrderAmount:(v,p)=>v===p.amount,
 matchesSoxaraSettlement:(a,n)=>a.walletId===n.walletId
}
let saved,confirmed
const db={async query(sql,args){
 if(sql.startsWith('SELECT event'))return {rows:[{event:t}]}
 if(sql.startsWith('SELECT'))return {rows:saved?[saved]:[]}
 if(sql.includes('INSERT INTO cargo_parking.checkouts')){
 const [ticket,prior_paid,amount,wallet,order_id,link,code,owner_id]=args
 saved={ticket,prior_paid,amount,wallet,order_id,link,code,owner_id}
 }else if(sql.startsWith('UPDATE'))saved.payment=args[0]
 else confirmed=args[1]
}}
await startCheckout(db,view,cfg,provider)
const n={walletId:'cargo-wallet',payment:{id:'xx',payment_link_id:'link',status:'completed',amount:900,currency:'USD',environment:'live'}}
await assert.rejects(acceptPayment(db,{...n,walletId:'other'},provider,cfg))
await assert.rejects(acceptPayment(db,{...n,payment:{...n.payment,amount:1}},provider,cfg))
assert.ok(!confirmed)
await acceptPayment(db,n,provider,cfg)
assert.equal(confirmed.amount,900)
assert.equal(confirmed.reference,'SOXARA-xx')
await acceptPayment(db,n,provider,cfg)
assert.notEqual(issue({kind:'Entry'},'s').pass,key)

