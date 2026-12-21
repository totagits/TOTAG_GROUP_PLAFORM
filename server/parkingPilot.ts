import type { Express } from 'express'
import { Pool } from 'pg'
import { record } from './parkingLedger.mjs'
export function parkingPilot(app: Express) {
  if (process.env.FR11_PILOT !== 'simulation') return
  const {FR11_GATE, FR11_OWNER, FR11_TEST_DATABASE_URL} = process.env
  if (!FR11_GATE || !FR11_OWNER || FR11_OWNER===FR11_GATE ||
      Math.min(FR11_GATE.length,FR11_OWNER.length)<32 || !FR11_TEST_DATABASE_URL ||
      FR11_TEST_DATABASE_URL===process.env.DATABASE_URL) throw Error('Check FR11 test configuration')
  const pool=new Pool({connectionString:FR11_TEST_DATABASE_URL})
  app.post('/api/fr11/simulation',async (req,res)=>{
    res.set('Cache-Control','no-store')
    const token=req.headers.authorization
    const role=token==='Bearer '+FR11_OWNER?'Owner':token==='Bearer '+FR11_GATE?'Gate':null
    if(!role){res.status(401).json({error:'Check pilot access key'});return}
    const db=await pool.connect().catch(()=>null)
    if(!db){res.status(503).json({error:'Database unavailable'});return}
    try {
      await db.query('BEGIN')
      await db.query('SELECT pg_advisory_xact_lock(110026)')
      const events=(await db.query('SELECT event FROM fr11_test_events ORDER BY seq')).rows.map(r=>r.event)
      if(req.body.action){
        if(req.body.version!==events.length){
          await db.query('ROLLBACK')
          res.status(409).json({error:'Ledger changed. Refresh before retrying.'});return
        }
        let event
        try {event=record(events,req.body.action,role)}
        catch(err){await db.query('ROLLBACK');res.status(400).json({error:err instanceof Error?err.message:'Invalid action'});return}
        await db.query('INSERT INTO fr11_test_events(event) VALUES ($1)',[event])
        events.push(event)
      }
      await db.query('COMMIT')
      res.json({events,role})
    } catch {
      await db.query('ROLLBACK').catch(()=>{})
      res.status(503).json({error:'Check test ledger and refresh before retrying'})
    } finally {db.release()}
  })
}
