import {record,apply,balance,day} from './parkingLedger.mjs'
import assert from 'node:assert/strict'
const events=[], entry={kind:'Entry',type:'Sedan',plate:'demo 123',segment:'Private crossing'}
const add=(a,at=0,role='Gate')=>events.push(record(events,a,role,at))
add(entry)
const {id}=events[0]
assert.throws(()=>add({...entry,plate:'DEMO-123'}))
assert.equal(balance(apply(events).active[0],day).due,200)
assert.equal(balance(apply(events).active[0],day+1).due,400)
add({kind:'Payment',id,amount:200})
add({kind:'Exit',id},day+1)
assert.equal(events.at(-1).kind,'Blocked exit')
const credit={kind:'Credit',id,amount:50,reason:'Test only'}
assert.throws(()=>add(credit,day+1))
add(credit,day+1,'Owner')
assert.throws(()=>add({kind:'Payment',id,amount:200},day+1))
add({kind:'Payment',id,amount:150},day+1)
add({kind:'Exit',id},day+1)
assert.equal(apply(events).active.length,0)
assert.throws(()=>add({kind:'Exit',id},day+1))
add(entry,day+2)
add({kind:'Count',count:3},day+3)
assert.equal(events.at(-1).expected,1)
add({...entry,kind:'Survey',days:4,answer:'Yes'},day+4)
assert.equal(events.at(-1).plate,undefined)
