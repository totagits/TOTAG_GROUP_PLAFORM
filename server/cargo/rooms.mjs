import { randomBytes } from 'node:crypto'
import {issue, publicView} from './pass.mjs'
import { record,apply } from './ledger.mjs'

// Volatile training data only. No storage, staff sessions, or provider imports.
export const roles = {
  Gate: ['Entry','Survey'],
  Finance: ['Payment'],
  Security: ['Count','Exit','Hold'],
  Owner: ['Credit','Clear','Rate issued','Rate edited','Rate deleted']
}
const rooms = new Map()
const makeCode = () => randomBytes(18).toString('hex')
export function training(input,now=Date.now()) {
  for(const [key,room] of rooms) if(room.until<=now) rooms.delete(key)
  let code=input.code
  if(input.start===true) {
    if(rooms.size>=64)throw Error('All practice rooms are busy.')
    const codes=Object.fromEntries(['Trainer',...Object.keys(roles)].map(r=>[r,makeCode()]))
    code=codes.Trainer
    const events=[]
    for(const [type,plate,hours,segment] of [['SUV','DEMO101',55,'Private crossing'],['Sedan','DEMO202',3,'Private crossing'],['Trailer','DEMO303',2,'Commercial']]){
      events.push(record(events,{kind:'Entry',type,plate,segment},'Gate',now-hours*3600000))
    }
    events.push(record(events,{kind:'Payment',id:events[1].id,amount:200},'Finance',now))
    events.forEach(e=>issue(e,"p"))
    rooms.set(code,{codes,events,until:now+8*3600000,bytes:0})
  }
  const room=[...rooms.values()].find(r=>Object.values(r.codes).includes(code))
  if(!room)throw Error('Room expired or code invalid. Check your code or start again.')
  const access=Object.keys(room.codes).find(k=>room.codes[k]===code)
  const role=access==='Trainer'?(input.role||'Gate'):access
  if(!Object.hasOwn(roles,role)||typeof role!=='string')throw Error('Unknown workspace')
  const {events,until}=room
  if(input.action){
    if(input.version!==events.length)throw Error('Parking records changed. Refresh before retrying.')
    if(!roles[role].includes(input.action.kind))throw Error('Use the correct workspace for this action.')
    if(events.length>=500)throw Error('Start another training room.')
    const next=record(events,input.action,role,now)
    const size=Buffer.byteLength(JSON.stringify(next))
    if(size+room.bytes>512000)throw Error('Room full. Start another room or omit photos.')
    room.bytes+=size
    events.push(issue(next,"p"))
  }
  return {role,rates:apply(events).rates,code,events,until,now,capacity:24,codes:access==='Trainer'?room.codes:undefined}
}
export function practicePass(key,action,amount,now=Date.now()){
 for(const room of rooms.values()){
  if(room.until<=now)continue
  const events=room.events
  const view=publicView(events,key,now)
  if(!view)continue
  if(action==='pay'&&view.due>0&&amount===view.due&&!view.exit&&events.length<500){
    const payment=record(events,{kind:'Payment',amount,id:view.id},'Finance',now)
    payment.method='Customer simulation'
    events.push(payment)
    return publicView(events,key,now)
  }
  return view
 }
 return null
}
export function mountParking(app) {
  app.get('/cargo/parking',(_req,res)=>res.set('Cache-Control','no-store').sendFile('parking-test.html',{root:'dist/public'}))
  app.post('/cargo/parking/practice',(req,res)=>{
    res.set('Cache-Control','no-store')
    if(!req.is('application/json') || (req.get('sec-fetch-site')!=='same-origin' && req.get('origin')!=='https://'+req.get('host')))return res.status(403).json({error:'Open practice directly on the Cargo website.'})
    try {res.json(training(req.body))}
    catch(error){res.status(400).json({error:error.message})}
  })
}


