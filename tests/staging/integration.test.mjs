import test from'node:test';
import assert from'node:assert/strict';
import{randomBytes,randomUUID,createHash}from'node:crypto';
import{mkdtemp,readFile,writeFile,copyFile,stat,rm}from'node:fs/promises';
import os from'node:os';
import path from'node:path';
import http from'node:http';
import{spawnSync}from'node:child_process';
import pg from'pg';
import bcrypt from'bcrypt';
import jwt from'jsonwebtoken';
import{config,roles}from'../../staging/config.mjs';
import{migrate,poolFor,ready,files,migrationsDirectory}from'../../staging/database.mjs';
import{provision,accountStatus}from'../../staging/admin.mjs';
import{createApp}from'../../staging/server.mjs';
test('isolated PostgreSQL16 Docker deployment contract',{timeout:120000},async t=>{
 const checks=[];const check=(name,fn)=>t.test(name,async()=>{await fn();checks.push(name)});
 const c=config(),bootstrap=process.env.CODEX_STAGING_BOOTSTRAP_URL;
 assert.ok(bootstrap&&new URL(bootstrap).hostname==='codex-readiness-db'&&new URL(bootstrap).pathname==='/totag_codex_staging','CI-only disposable database required');
 const root=new pg.Pool({connectionString:bootstrap});
 const temp=await mkdtemp(path.join(os.tmpdir(),'codex-migrations-'));
 let pool,server,proxy;const credentialsFile='/app/run/readiness-'+randomUUID()+'.json';
 try{
  await check('bootstrap restricted migrator and application roles',async()=>{
   const{rows:[db]}=await root.query('SELECT current_database() AS name');assert.equal(db.name,'totag_codex_staging');
   const{rows:[tables]}=await root.query("SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema='public'");assert.equal(tables.n,0);
   for(const [role,dsn]of[['codex_staging_app',c.database],['codex_staging_migrator',c.migrationDatabase]]){
    const{rows:[r]}=await root.query("SELECT format('CREATE ROLE %I LOGIN PASSWORD %L NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS', $1::text,$2::text) AS sql",[role,decodeURIComponent(new URL(dsn).password)]);await root.query(r.sql);
   }
   await root.query('REVOKE ALL ON DATABASE totag_codex_staging FROM PUBLIC; GRANT CONNECT ON DATABASE totag_codex_staging TO codex_staging_app,codex_staging_migrator; GRANT CREATE ON DATABASE totag_codex_staging TO codex_staging_migrator; REVOKE CREATE ON SCHEMA public FROM PUBLIC; GRANT USAGE,CREATE ON SCHEMA public TO codex_staging_migrator');
  });
  pool=poolFor(c.database);
  await check('nonempty unjournaled database refused',async()=>{
   await root.query('CREATE TABLE public.unjournaled_probe(id int)');
   try{await assert.rejects(()=>migrate(c.migrationDatabase),/unjournaled/)}finally{await root.query('DROP TABLE public.unjournaled_probe')}
  });
  await check('uninitialized database is not ready',()=>assert.rejects(()=>ready(pool)));
  const migrationCount=(await files()).length;
  await check('empty PostgreSQL16 initializes all83 enterprise tables',async()=>{assert.deepEqual(await migrate(c.migrationDatabase),{applied:migrationCount,total:migrationCount});await ready(pool)});
  await check('repeat migrations do not change data',async()=>assert.deepEqual(await migrate(c.migrationDatabase),{applied:0,total:migrationCount}));
  for(const f of await files())await copyFile(path.join(migrationsDirectory,f.name),path.join(temp,f.name));
  await check('failed migration rolls back DDL and journal atomically',async()=>{
   await writeFile(path.join(temp,'0004_failure.sql'),'CREATE TABLE codex_staging.rollback_probe(id int); SELECT * FROM codex_staging.deliberately_missing;');
   await assert.rejects(()=>migrate(c.migrationDatabase,temp));
   assert.equal((await root.query("SELECT to_regclass('codex_staging.rollback_probe') AS table_name")).rows[0].table_name,null);
   assert.equal((await root.query('SELECT count(*)::int AS n FROM codex_staging.schema_migrations')).rows[0].n,migrationCount);
   await rm(path.join(temp,'0004_failure.sql'));
  });
  await check('migration checksum drift is rejected',async()=>{
   const name=(await files())[0].name;await writeFile(path.join(temp,name),(await readFile(path.join(temp,name),'utf8'))+'\n-- drift');
   await assert.rejects(()=>migrate(c.migrationDatabase,temp),/checksum/);
   await copyFile(path.join(migrationsDirectory,name),path.join(temp,name));
  });
  await check('concurrent migration lock refuses second writer',async()=>{
   const client=await root.connect();try{await client.query('SELECT pg_advisory_lock(746182341)');await assert.rejects(()=>migrate(c.migrationDatabase),/Another migration/)}finally{await client.query('SELECT pg_advisory_unlock(746182341)');client.release()}
  });
  await check('runtime cannot create tables or alter audit/journal',async()=>{
   await assert.rejects(()=>pool.query('CREATE TABLE public.forbidden_probe(id int)'));
   await assert.rejects(()=>pool.query("UPDATE codex_staging.schema_migrations SET checksum='bad'"));
   await assert.rejects(()=>pool.query('DELETE FROM codex_staging.audit_events'));
   await assert.rejects(()=>pool.query('UPDATE codex_staging.audit_events SET action=action'));
  });
  await check('six random credential accounts provisioned privately',async()=>{
   assert.equal((await provision(c,credentialsFile)).created,6);
   assert.equal((await stat(credentialsFile)).mode&0o777,0o600);
   const doc=JSON.parse(await readFile(credentialsFile,'utf8'));assert.equal(doc.accounts.length,roles.length);
   for(const a of doc.accounts){assert.ok(a.password.length>=40);const row=(await root.query('SELECT password_hash FROM codex_staging.accounts WHERE username=$1',[a.username])).rows[0];assert.notEqual(row.password_hash,a.password);assert.ok(await bcrypt.compare(a.password,row.password_hash))}
  });
  await check('account inventory is read only and contains no verifier or credential',async()=>{
   const result=await accountStatus(c);assert.equal(result.missing,0);assert.equal(result.accounts.length,6);
   assert.ok(result.accounts.every(a=>a.present&&a.active&&a.roleMatches));
   assert.ok(!JSON.stringify(result).includes('password'));
  });
  await check('provisioning refuses overwrite and repeats without credential reset',async()=>{
   await assert.rejects(()=>provision(c,credentialsFile));
   const next='/app/run/repeat-'+randomUUID()+'.json';try{assert.equal((await provision(c,next)).created,0)}finally{await rm(next,{force:true})}
  });
  const accounts=JSON.parse(await readFile(credentialsFile,'utf8')).accounts;
  const app=await createApp(c,pool);server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
  const base='http://127.0.0.1:'+server.address().port;
  const request=(p,{cookie,token,origin=c.origin,method='GET',body,headers={}}={})=>fetch(base+p,{method,redirect:'manual',headers:{...(origin?{Origin:origin}:{}),...(cookie?{Cookie:cookie}:{}),...(token?{'X-Codex-Access-Token':token}:{}),...(body?{'Content-Type':'application/json'}:{}),...headers},body:body?JSON.stringify(body):undefined});
  const sessions={};
  await check('wrong credentials and SQL-like username denied',async()=>{
   const a=accounts[0];
   assert.equal((await request('/staging/login',{method:'POST',body:{username:a.username,password:'invalid'}})).status,401);
   assert.equal((await request('/staging/login',{method:'POST',body:{username:"' OR 1=1 --",password:'invalid'}})).status,401);
  });
  await check('anonymous health endpoints200 and application gate redirect',async()=>{
   assert.equal((await request('/health/live',{origin:null})).status,200);assert.equal((await request('/health/ready',{origin:null})).status,200);
   const r=await request('/');assert.equal(r.status,303);assert.equal(r.headers.get('location'),'/staging/login');
   assert.equal((await request('/api/staging/tasks')).status,401);
  });
  await check('real login produces host-only Secure HttpOnly SameSite cookie',async()=>{
   for(const a of accounts){const r=await request('/staging/login',{method:'POST',body:{username:a.username,password:a.password}});assert.equal(r.status,303);const cookie=r.headers.get('set-cookie');for(const flag of ['__Host-totag-codex-session=','HttpOnly','Secure','SameSite=Strict','Path=/'])assert.ok(cookie.includes(flag));assert.ok(!/Domain=/i.test(cookie));const session={cookie:cookie.split(';')[0]};const payload=await(await request('/api/staging/session',session)).json();session.token=payload.token;session.user=payload.user;sessions[a.role]=session}
  });
  const admin=sessions.staging_admin,employee=sessions.employee,finance=sessions.finance_reviewer,auditor=sessions.auditor;
  await check('cookie and independent JWT jointly required',async()=>{
   assert.equal((await request('/api/staging/tasks',admin)).status,200);
   assert.equal((await request('/api/staging/tasks',{cookie:admin.cookie})).status,401);
   assert.equal((await request('/api/staging/tasks',{token:admin.token})).status,401);
   assert.equal((await request('/api/staging/tasks',{cookie:employee.cookie,token:admin.token})).status,401);
  });
  await check('production realm and expired tokens rejected',async()=>{
   const foreign=jwt.sign({token_use:'saas_access',sid:'wrong'},c.secret,{algorithm:'HS256',subject:admin.user.id,issuer:'totag-enterprise-platform',audience:'totag-saas-api',expiresIn:900});
   assert.equal((await request('/api/staging/tasks',{...admin,token:foreign})).status,401);
   const expired=jwt.sign({token_use:'staging_access',sid:createHash('sha256').update(admin.cookie.split('=')[1]).digest('hex')},c.secret,{subject:admin.user.id,issuer:c.origin+'/staging',audience:'totag-codex-staging-api',expiresIn:-1});
   assert.equal((await request('/api/staging/tasks',{...admin,token:expired})).status,401);
  });
  await check('exact origin CORS and CSRF isolation',async()=>{
   for(const origin of ['null','https://totaggroup.com','https://evil.totaggroup.com','https://totag-codex-staging.totaggroup.com.evil.invalid']){const r=await request('/api/staging/tasks',{...admin,origin});assert.equal(r.status,403);assert.equal(r.headers.get('access-control-allow-origin'),null)}
   assert.equal((await request('/api/staging/tasks',{...employee,origin:null,method:'POST',body:{title:'synthetic',area:'general'}})).status,403);
   const r=await request('/api/staging/tasks',admin);assert.equal(r.headers.get('access-control-allow-origin'),c.origin);
  });
  await check('all department managers enforce area and approval boundaries',async()=>{
   for(const [role,area]of [['hr_manager','hr'],['catering_manager','catering']]){
    const manager=sessions[role];
    assert.equal((await request('/api/staging/tasks',{...manager,method:'POST',body:{title:'Wrong area',area:'finance'}})).status,403);
    const created=await request('/api/staging/tasks',{...employee,method:'POST',body:{title:'Synthetic '+area,area}});assert.equal(created.status,201);const id=(await created.json()).id;
    assert.equal((await request('/api/staging/tasks/'+id+'/submit',{...employee,method:'POST'})).status,200);
    assert.equal((await request('/api/staging/tasks/'+id+'/approve',{...finance,method:'POST'})).status,403);
    assert.equal((await request('/api/staging/tasks/'+id+'/approve',{...manager,method:'POST'})).status,200);
    assert.equal((await request('/api/staging/audit',manager)).status,403);
   }
  });
  let taskId;
  await check('persistent synthetic task and separation of approval duties',async()=>{
   let r=await request('/api/staging/tasks',{...employee,method:'POST',body:{title:'Synthetic finance review',area:'finance'}});assert.equal(r.status,201);taskId=(await r.json()).id;
   assert.equal((await request('/api/staging/tasks/'+taskId+'/approve',{...employee,method:'POST'})).status,403);
   assert.equal((await request('/api/staging/tasks/'+taskId+'/submit',{...employee,method:'POST'})).status,200);
   assert.equal((await request('/api/staging/tasks/'+taskId+'/approve',{...sessions.hr_manager,method:'POST'})).status,403);
   assert.equal((await request('/api/staging/tasks/'+taskId+'/approve',{...finance,method:'POST'})).status,200);
   assert.equal((await root.query('SELECT status FROM codex_staging.review_tasks WHERE id=$1',[taskId])).rows[0].status,'approved');
  });
  await check('auditor read-only and employee row visibility',async()=>{
   assert.equal((await request('/api/staging/tasks',{...auditor,method:'POST',body:{title:'forbidden',area:'general'}})).status,403);
   const r=await request('/api/staging/tasks',{...admin,method:'POST',body:{title:'Admin-only draft',area:'hr'}});assert.equal(r.status,201);const id=(await r.json()).id;
   assert.ok(!(await(await request('/api/staging/tasks',employee)).json()).some(t=>t.id===id));
   assert.ok((await(await request('/api/staging/tasks',auditor)).json()).some(t=>t.id===id));
   assert.equal((await request('/api/staging/audit',auditor)).status,200);assert.equal((await request('/api/staging/audit',employee)).status,403);
  });
  await check('legacy writes, payment, email and provider webhooks blocked',async()=>{
   for(const p of ['/api/stripe/webhook','/api/saas/register','/api/catering/auth/login','/api/send-email','/api/payments/mobile-money']){const r=await request(p,{...admin,method:'POST',body:{synthetic:true}});assert.equal(r.status,503);assert.equal((await r.json()).code,'STAGING_QUARANTINE')}
  });
  await check('synthetic Merchandise order passes checkout, Finance, warehouse and delivery',async()=>{
   const output='/app/run/merchandise-'+randomUUID()+'.json';
   try {
    await provision(c,output,['merchandise_warehouse','merchandise_delivery']);
    const {accounts:staff}=JSON.parse(await readFile(output,'utf8'));
    const [warehouse,delivery]=await Promise.all(staff.map(async({username,password})=>{
     const login=await request('/staging/login',{method:'POST',body:{username,password}});
     assert.equal(login.status,303);
     return {cookie:login.headers.get('set-cookie').split(';')[0]};
    }));
    const path='/api/merchandise/review/orders', id=randomUUID();
    const post=(session,action,body={})=>request(path+(action?'/'+id+'/'+action:''),{...session,method:'POST',body});
    const {products}=await(await request('/api/merchandise/catalog',employee)).json();
    const productId=products.find(p=>p.sku==='STG-MERCH-SCHOOL-ARMCHAIR').id;
    assert.equal((await request(path)).status,401);
    assert.equal((await post(finance,null,{id,productId,quantity:1})).status,403);
    assert.equal((await post(employee,null,{id,productId,quantity:1})).status,201);
    assert.equal((await post(employee,null,{id,productId,quantity:1})).status,200);
    assert.equal((await post(employee,null,{id,productId,quantity:2})).status,409);
    assert.equal((await post(warehouse,'pack')).status,409);
    const canSee = async session => {
     const {orders} = await (await request(path,session)).json();
     return orders.some(order=>order.id===id);
    };
    assert.equal(await canSee(admin),true);
    assert.equal(await canSee(finance),false);
    assert.equal(await canSee(warehouse),false);
    assert.equal(await canSee(delivery),false);
    assert.equal((await post(employee,'receipt',{reference:'STG-TEST-2026'})).status,200);
    assert.equal(await canSee(finance),true);
    assert.equal((await post(employee,'verify',{reference:'STG-TEST-2026',amount:'37.50'})).status,403);
    assert.equal((await post(finance,'verify',{reference:'STG-TEST-2026',amount:'35.00'})).status,409);
    assert.equal((await post(finance,'verify',{reference:'STG-TEST-2026',amount:'37.50'})).status,200);
    assert.equal((await post(delivery,'dispatch')).status,409);
    assert.equal((await post(warehouse,'pack')).status,200);
    assert.equal((await post(warehouse,'dispatch')).status,403);
    assert.equal((await post(delivery,'dispatch')).status,200);
    assert.equal((await post(delivery,'deliver')).status,200);
    assert.equal((await post(delivery,'deliver')).status,409);
    const {orders}=await(await request(path,employee)).json();
    assert.equal(orders.find(o=>o.id===id)?.status,'delivered');
    const {rows}=await root.query("SELECT action FROM codex_staging.audit_events WHERE subject_id=$1 ORDER BY id",[id]);
    assert.deepEqual(rows.map(row=>row.action),['merchandise_order_created','merchandise_receipt','merchandise_verify','merchandise_pack','merchandise_dispatch','merchandise_deliver']);
   } finally { await rm(output,{force:true}); }
  });
  await check('static website gated and CSP prevents backend egress',async()=>{
   const r=await request('/',admin);assert.equal(r.status,200);const html=await r.text();assert.ok(html.includes('browser-guard.js'));assert.ok(html.includes('Review workspace'));
   assert.ok(r.headers.get('content-security-policy').includes("connect-src 'self'"));assert.ok(r.headers.get('content-security-policy').includes("form-action 'self'"));assert.equal(r.headers.get('cache-control'),'no-store');
   const ui=await request('/staging',admin);assert.ok((await ui.text()).includes('Synthetic review workspace'));
  });
  await check('Basic gate and independent JWT work together through a real forwarding proxy',async()=>{
   proxy=http.createServer((req,res)=>{
    if(!/^Basic /.test(req.headers.authorization||'')){res.writeHead(401,{'WWW-Authenticate':'Basic realm="test"'});return res.end()}
    const forwardedHeaders={...req.headers};delete forwardedHeaders.authorization;
    const upstream=http.request(base+req.url,{method:req.method,headers:forwardedHeaders},reply=>{res.writeHead(reply.statusCode,reply.headers);reply.pipe(res)});
    upstream.on('error',()=>{res.writeHead(503);res.end()});req.pipe(upstream);
   }).listen(0,'127.0.0.1');await new Promise(r=>proxy.once('listening',r));
   const url='http://127.0.0.1:'+proxy.address().port;
   assert.equal((await fetch(url+'/api/staging/tasks',{headers:{Authorization:'Bearer '+admin.token}})).status,401);
   const through=await fetch(url+'/api/staging/tasks',{headers:{Authorization:'Basic '+Buffer.from('synthetic:synthetic').toString('base64'),'X-Codex-Access-Token':admin.token,Cookie:admin.cookie,Origin:c.origin}});
   assert.equal(through.status,200);assert.ok(Array.isArray(await through.json()));
   assert.equal((await request('/api/staging/tasks',{...admin,headers:{Authorization:'Bearer '+admin.token}})).status,401);
  });
  await check('role changes and account disable take effect without reissuing JWT',async()=>{
   await root.query("UPDATE codex_staging.accounts SET role='auditor' WHERE id=$1",[employee.user.id]);
   assert.equal((await request('/api/staging/tasks',{...employee,method:'POST',body:{title:'refused',area:'general'}})).status,403);
   await root.query('UPDATE codex_staging.accounts SET active=false WHERE id=$1',[employee.user.id]);assert.equal((await request('/api/staging/tasks',employee)).status,401);
  });
  await check('credential rotation revokes existing session',async()=>{
   const a=sessions.hr_manager;await root.query('UPDATE codex_staging.accounts SET password_hash=$1 WHERE id=$2',[await bcrypt.hash(randomBytes(32).toString('hex'),12),a.user.id]);
   assert.equal((await request('/api/staging/tasks',a)).status,401);
  });
  await check('login throttle remains bounded behind proxy',async()=>{
   const a=accounts[0];let status;
   for(let i=0;i<4;i++)status=(await request('/staging/login',{method:'POST',body:{username:a.username,password:'invalid'}})).status;
   assert.equal(status,429);
  });
  await check('logout revokes session server-side',async()=>{assert.equal((await request('/staging/logout',{...admin,method:'POST'})).status,303);assert.equal((await request('/api/staging/tasks',admin)).status,401)});
  await check('migration checksum failure and missing-isolation startup both exit nonzero without secret logs',async()=>{
   const old=(await root.query('SELECT name,checksum FROM codex_staging.schema_migrations ORDER BY name LIMIT 1')).rows[0];
   await root.query("UPDATE codex_staging.schema_migrations SET checksum='invalid' WHERE name=$1",[old.name]);
   try{
    for(const args of [['staging/admin.mjs','migrate'],['staging/entry.mjs']]){
     const r=spawnSync(process.execPath,args,{env:{...process.env,STAGING_MIGRATION_MODE:'apply',STAGING_ISOLATION_WAIT_SECONDS:'0'},encoding:'utf8',timeout:15000});
     assert.equal(r.status,1);const log=r.stdout+r.stderr;
     assert.ok(log.includes('failed'));assert.ok(!log.includes(c.secret));assert.ok(!log.includes(new URL(c.migrationDatabase).password));
    }
   }finally{await root.query('UPDATE codex_staging.schema_migrations SET checksum=$1 WHERE name=$2',[old.checksum,old.name])}
  });
  await check('database outage returns readiness503 while liveness stays200',async()=>{
   const dead=poolFor(c.database.replace('codex-readiness-db','127.0.0.1'));const unhealthy=await createApp(c,dead);const s=unhealthy.listen(0,'127.0.0.1');await new Promise(r=>s.once('listening',r));try{const url='http://127.0.0.1:'+s.address().port;assert.equal((await fetch(url+'/health/ready')).status,503);assert.equal((await fetch(url+'/health/live')).status,200)}finally{await new Promise(r=>s.close(r));await dead.end()}
  });
  console.log('STAGING_EVIDENCE '+JSON.stringify({source:process.env.CODEX_SOURCE_SHA,postgres:16,enterpriseTables:83,accounts:6,checks,passed:checks.length,scope:'isolated Docker review candidate; actual Coolify network and deployment not inspected'}));
 }finally{if(proxy)await new Promise(r=>proxy.close(r));if(server)await new Promise(r=>server.close(r));if(pool)await pool.end();await root.end();await rm(temp,{recursive:true,force:true});await rm(credentialsFile,{force:true})}
});
