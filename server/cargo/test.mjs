import assert from 'node:assert/strict'
import {training} from './rooms.mjs'
const room=training({start:true}), {codes}=room
let v=room.events.length
const send=(role,kind,data={})=>training({code:codes[role],action:{kind,...data},role:'Owner',version:v})
const entry={type:'Sedan',plate:'TEST123',segment:'Private crossing'}
assert.throws(()=>send('Finance','Entry',entry))
const id=send('Gate','Entry',entry).events.at(-1).id
assert.throws(()=>send('Gate','Entry',{...entry,plate:'OTHER'}))
v++
assert.throws(()=>send('Gate','Entry',entry))
assert.equal(send('Security','Exit',{id}).events.at(-1).kind,'Blocked exit')
v++
assert.throws(()=>send('Gate','Credit',{id,amount:50,reason:'training'}))
send('Owner','Credit',{id,amount:50,reason:'training'})
v++
assert.throws(()=>send('Finance','Payment',{id,amount:200}))
send('Finance','Payment',{id,amount:150})
v++
assert.equal(send('Security','Exit',{id}).events.at(-1).kind,'Exit')
v++
assert.equal(send('Security','Count',{count:3}).events.at(-1).expected,3)
v++
assert.equal(send('Gate','Survey',{...entry,days:3,answer:'Yes'}).codes,undefined)
assert.equal(training({start:true}).events.length,4)
assert.throws(()=>training({code:'x'}))
assert.throws(()=>training({code:room.code},room.until))
