import {staffEvent,mountStaffParking} from './staff.mjs'
import {day,apply,balance} from './ledger.mjs'
import assert from 'node:assert/strict'
const a=[],entry={kind:'Entry',plate:'TEST-13',type:'Sedan',segment:'Private crossing',bay:'B01'}
const add=(role,data,at=0)=>a.push(staffEvent(a,data,role,2,at))
add('Gate',entry)
const {id}=a[0]
assert.throws(()=>add('Gate',{...entry,plate:'TEST55'}))
assert.throws(()=>add('Gate',{...entry,plate:'TEST55',bay:'B03'}))
const payment={id,kind:'Payment',amount:200,reference:'BANK-1234',confirmed:true}
assert.throws(()=>add('Gate',payment))
assert.throws(()=>add('Finance',{...payment,confirmed:false}))
add('Finance',payment)
add('Security',{id,kind:'Hold',reason:'Lost ticket'})
add('Security',{id,kind:'Exit'})
assert.equal(a.at(-1).kind,'Blocked exit')
assert.throws(()=>add('Security',{id,kind:'Clear',reason:'identity confirmed'}))
add('Owner',{id,kind:'Clear',reason:'identity confirmed'})
assert.equal(balance(apply(a).active[0],day).due,0)
assert.equal(balance(apply(a).active[0],day+1).due,200)
assert.throws(()=>add('Finance',payment,day+1))
add('Finance',{...payment,reference:'BANK-1235'},day+1)
add('Security',{id,kind:'Exit'},day+1)
assert.equal(apply(a).active.length,0)
add('Gate',entry,day+2)
assert.equal(apply(a).active.length,1)
delete process.env.CARGO_PARKING_MODE
mountStaffParking({get(){},post(){assert.fail('Staff endpoint available by default')}},null,null)

const edit={kind:'Rate edited',previous:'Sedan',type:'Sedan',rate:375}
for(const role of ['Gate','Finance','Security'])assert.throws(()=>add(role,edit))
add('Owner',edit)
assert.equal(apply(a).active[0].rate,200)
add('Gate',{...entry,plate:'NEW01',bay:'B02',rate:1})
assert.equal(apply(a).active[1].rate,375)
add('Owner',{kind:'Rate deleted',previous:'Sedan'})
assert.equal(apply(a).rates.Sedan,undefined)
assert.equal(apply(a).active[1].rate,375)
assert.throws(()=>add('Gate',{...entry,kind:'Survey',days:1,answer:'Yes'}))
const issueRate={kind:'Rate issued',type:'Van',rate:425}
for(const rate of [0,-1,0.5,Infinity,'300'])assert.throws(()=>add('Owner',{...issueRate,rate}))
add('Owner',issueRate)
assert.throws(()=>add('Owner',{...issueRate,type:' van '}))
add('Gate',{...entry,kind:'Survey',type:'Van',days:1,answer:'Yes'})
assert.equal(a.at(-1).rate,425)
assert.equal(apply(JSON.parse(JSON.stringify(a))).rates.Van,425)
