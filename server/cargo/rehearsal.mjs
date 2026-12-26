import {readFile} from 'node:fs/promises'
import {randomUUID} from 'node:crypto'
import assert from 'node:assert/strict'
import pg from 'pg'
import {mountStaffParking} from './staff.mjs'
if(process.env.CARGO_REHEARSAL!=='disposable')throw Error('Requires isolated local test service')
const connect=()=>new pg.Pool({host:'127.0.0.1',port:5448,user:'testparking',database:'testparking',password:'disposable',ssl:false})
let pool=connect(),handler
function mount(){
 process.env.CARGO_PARKING_MODE='staff'
 process.env.CARGO_PARKING_BAYS='2'
 mountStaffParking({get(){},post(path,guard,fn){handler=fn}},pool,null)
}
async function send(role,action,version,requestId=randomUUID()){
 const res={locals:{operationsStaffId:'tester-'+role,operationsStaffRole:'parking_'+role},code:200,status(n){this.code=n;return this},json(data){this.data=data}}
 await handler({body:{action,version,requestId},is:()=>true},res)
 return res
}
try{
 await pool.query(await readFile(new URL('./schema.sql',import.meta.url),'utf8'))
 mount()
 const action={kind:'Entry',plate:'DEMO1',bay:'B01',type:'Sedan',segment:'Private crossing'}
 const idempotent=randomUUID()
 const results=await Promise.all([send('gate',action,0,idempotent),send('gate',{...action,plate:'DEMO2'},0)])
 assert.deepEqual(results.map(r=>r.code).sort(),[200,409])
 if(results[0].code===200)assert.equal((await send('gate',action,0,idempotent)).data.events.length,1)
 const id=results.find(r=>r.code===200).data.events[0].id
 const payment={kind:'Payment',id,amount:200,confirmed:true,reference:'FICTIONAL0001'}
 assert.equal((await send('gate',payment,1)).code,400)
 assert.equal((await send('security',{kind:'Exit',id},1)).data.events.at(-1).kind,'Blocked exit')
 const rid=randomUUID()
 await send('finance',payment,2,rid)
 assert.equal((await send('finance',payment,2,rid)).data.events.length,3)
 await pool.end()
 pool=connect()
 mount()
 const ledger=(await send('owner')).data.events
 assert.equal(ledger.length,3)
 assert.equal(ledger[2].actor,'tester-finance')
 assert.equal((await send('security',{kind:'Exit',id},3)).data.events.at(-1).kind,'Exit')
 console.log('PostgreSQL concurrency, access, payment replay, reconnection and exit passed')
}finally{await pool.end()}

