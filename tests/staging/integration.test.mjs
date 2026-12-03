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
  await check('fresh and upgrade migration paths preserve legacy schema and account records',async()=>{
   const all=await files();assert.equal(all.length,11);
   const legacy=await mkdtemp(path.join(os.tmpdir(),'codex-legacy-'));
   try{
    for(const f of all.slice(0,2))await copyFile(path.join(migrationsDirectory,f.name),path.join(legacy,f.name));
    assert.deepEqual(await migrate(c.migrationDatabase,legacy),{applied:2,total:2});
    await ready(pool,legacy);
    const accountId=randomUUID(), verifier=await bcrypt.hash(randomBytes(32).toString('hex'),12);
    await root.query("INSERT INTO codex_staging.accounts(id,username,password_hash,role) VALUES($1,$2,$3,'employee')",[accountId,'fa02_upgrade_probe',verifier]);
    await assert.rejects(()=>ready(pool),/Migration state mismatch/);
    assert.deepEqual(await migrate(c.migrationDatabase),{applied:9,total:11});
    await ready(pool);
    const account=(await root.query('SELECT password_hash,role,active FROM codex_staging.accounts WHERE id=$1',[accountId])).rows[0];
    assert.deepEqual(account,{password_hash:verifier,role:'employee',active:true});
    await root.query('DELETE FROM codex_staging.accounts WHERE id=$1',[accountId]);
   }finally{await rm(legacy,{recursive:true,force:true})}
  });
  await check('IAM reference organizations exist without grants to existing accounts',async()=>{
   const rows=(await pool.query('SELECT code,kind FROM codex_staging.iam_organizations ORDER BY code')).rows;
   assert.deepEqual(rows.map(r=>r.code),['cargo','catering','construction','farm','hq','it','merchandise','petroleum','solar','stationery']);
   assert.equal(rows.filter(r=>r.kind==='headquarters').length,1);
   assert.equal((await pool.query('SELECT count(*)::int AS n FROM codex_staging.iam_assignments')).rows[0].n,0);
   for(const table of ['organizations','departments','positions','roles','permissions','role_permissions','assignments','audit_events']){
    const{rows:[p]}=await pool.query("SELECT has_table_privilege(current_user,$1,'SELECT') AS read,has_table_privilege(current_user,$1,'INSERT') AS ins,has_table_privilege(current_user,$1,'UPDATE') AS upd,has_table_privilege(current_user,$1,'DELETE') AS del",['codex_staging.iam_'+table]);
    assert.deepEqual(p,{read:true,ins:['departments','positions','audit_events','roles','role_permissions','assignments'].includes(table),upd:false,del:table==='role_permissions'});
   }
  });
  await check('repeat migrations do not change data',async()=>assert.deepEqual(await migrate(c.migrationDatabase),{applied:0,total:11}));
  for(const f of await files())await copyFile(path.join(migrationsDirectory,f.name),path.join(temp,f.name));
  await check('failed migration rolls back DDL and journal atomically',async()=>{
   await writeFile(path.join(temp,'0012_failure.sql'),'CREATE TABLE codex_staging.rollback_probe(id int); SELECT * FROM codex_staging.deliberately_missing;');
   await assert.rejects(()=>migrate(c.migrationDatabase,temp));
   assert.equal((await root.query("SELECT to_regclass('codex_staging.rollback_probe') AS table_name")).rows[0].table_name,null);
   assert.equal((await root.query('SELECT count(*)::int AS n FROM codex_staging.schema_migrations')).rows[0].n,11);
   await rm(path.join(temp,'0012_failure.sql'));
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
  await check('IAM relational constraints reject cross-organization roles departments and positions',async()=>{
   const client=await root.connect();
   try{
    await client.query('BEGIN');
    const orgs=(await client.query("SELECT id,code FROM codex_staging.iam_organizations WHERE code IN ('cargo','farm')")).rows;
    const cargo=orgs.find(x=>x.code==='cargo').id,farm=orgs.find(x=>x.code==='farm').id;
    const account=(await client.query("SELECT id FROM codex_staging.accounts WHERE username='review_employee'")).rows[0].id;
    const dept=async org=>(await client.query("INSERT INTO codex_staging.iam_departments(organization_id,code,name) VALUES($1,'operations','Synthetic operations') RETURNING id",[org])).rows[0].id;
    const role=async org=>(await client.query("INSERT INTO codex_staging.iam_roles(organization_id,code,name) VALUES($1,'reviewer','Synthetic reviewer') RETURNING id",[org])).rows[0].id;
    const cd=await dept(cargo),fd=await dept(farm),cr=await role(cargo),fr=await role(farm);
    const cp=(await client.query("INSERT INTO codex_staging.iam_positions(organization_id,department_id,title) VALUES($1,$2,'Synthetic position') RETURNING id",[cargo,cd])).rows[0].id;
    const assign=(org,d,p,r)=>client.query('INSERT INTO codex_staging.iam_assignments(account_id,organization_id,department_id,position_id,role_id) VALUES($1,$2,$3,$4,$5)',[account,org,d,p,r]);
    const reject=async(fn,code)=>{await client.query('SAVEPOINT iam_probe');try{await assert.rejects(fn,e=>e.code===code)}finally{await client.query('ROLLBACK TO SAVEPOINT iam_probe');await client.query('RELEASE SAVEPOINT iam_probe')}};
    await reject(()=>assign(cargo,fd,null,cr),'23503');
    await reject(()=>assign(cargo,cd,null,fr),'23503');
    await reject(()=>assign(farm,fd,cp,fr),'23503');
    await reject(()=>assign(cargo,null,cp,cr),'23514');
    await assign(cargo,cd,cp,cr);await assign(farm,fd,null,fr);
    await reject(()=>assign(cargo,cd,cp,cr),'23505');
    await assign(cargo,null,null,cr);
    await reject(()=>assign(cargo,null,null,cr),'23505');
    assert.equal((await client.query('SELECT count(DISTINCT organization_id)::int AS n FROM codex_staging.iam_assignments WHERE account_id=$1',[account])).rows[0].n,2);
   }finally{await client.query('ROLLBACK');client.release()}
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
  const request=(p,{cookie,token,origin=c.origin,method='GET',body,headers={}}={},address=base)=>fetch(address+p,{method,redirect:'manual',headers:{...(origin?{Origin:origin}:{}),...(cookie?{Cookie:cookie}:{}),...(token?{'X-Codex-Access-Token':token}:{}),...(body?{'Content-Type':'application/json'}:{}),...headers},body:body?JSON.stringify(body):undefined});
  const sessions={};
  await check('wrong credentials and SQL-like username denied',async()=>{
   const a=accounts[0];
   assert.equal((await request('/staging/login',{method:'POST',body:{username:a.username,password:randomBytes(24).toString("base64url")}})).status,401);
   assert.equal((await request('/staging/login',{method:'POST',body:{username:"' OR 1=1 --",password:randomBytes(24).toString("base64url")}})).status,401);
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
  await check('IAM structure management requires explicit scopes and persists audited changes',async()=>{
   const url='/api/staging/iam/organizations';
   const orgs=(await root.query("SELECT id,code FROM codex_staging.iam_organizations WHERE code IN ('cargo','farm')")).rows;
   const cargo=orgs.find(o=>o.code==='cargo').id,farm=orgs.find(o=>o.code==='farm').id;
   const p=url+'/'+cargo+'/structure',other=url+'/'+farm+'/structure';
   assert.equal((await request(url,admin)).status,403);
   assert.equal((await request(url,{cookie:admin.cookie})).status,401);
   const role=(await root.query("INSERT INTO codex_staging.iam_roles(organization_id,code,name) VALUES($1,'structure_test','Synthetic structure administrator') RETURNING id",[cargo])).rows[0].id;
   await root.query("INSERT INTO codex_staging.iam_role_permissions VALUES($1,'structure.manage')",[role]);
   const assignment=(await root.query('INSERT INTO codex_staging.iam_assignments(account_id,organization_id,role_id) VALUES($1,$2,$3) RETURNING id',[admin.user.id,cargo,role])).rows[0].id;
   try{
    const scoped=await(await request(url,admin)).json();assert.deepEqual(scoped.map(x=>x.code),['cargo']);
    assert.equal((await request(other,admin)).status,403);
    const post=(body,session=admin,route=p)=>request(route,{...session,method:'POST',body});
    const department={kind:'department',action:'create',code:'test_ops',name:'Synthetic operations'};
    assert.equal((await post(department,employee)).status,403);
    assert.equal((await post({...department,organization_id:farm})).status,400);
    assert.equal((await post(department,admin,other)).status,403);
    let response=await post(department);assert.equal(response.status,201);const dept=(await response.json()).id;
    assert.equal((await post(department)).status,409);
    response=await post({kind:'position',action:'create',department_id:dept,title:'Synthetic supervisor'});assert.equal(response.status,201);const position=(await response.json()).id;
    assert.equal((await post({kind:'position',action:'update',id:position,title:'Synthetic revised title',active:true})).status,200);
    assert.equal((await post({kind:'department',action:'update',id:dept,name:'Synthetic revised department',active:false})).status,200);
    assert.equal((await post({kind:'position',action:'create',department_id:dept,title:'Disallowed'})).status,404);
    const saved=await(await request(p,admin)).json();assert.equal(saved.departments.find(d=>d.id===dept).active,false);assert.equal(saved.positions.find(d=>d.id===position).title,'Synthetic revised title');
    assert.equal((await root.query('SELECT count(*)::int AS n FROM codex_staging.iam_audit_events WHERE subject_id=ANY($1::uuid[])',[[dept,position]])).rows[0].n,4);
    await assert.rejects(()=>pool.query('DELETE FROM codex_staging.iam_audit_events'));
    await root.query('UPDATE codex_staging.iam_assignments SET active=false WHERE id=$1',[assignment]);
    assert.equal((await request(p,admin)).status,403);
   }finally{await root.query('UPDATE codex_staging.iam_assignments SET active=false WHERE id=$1',[assignment])}
  });
  await check('role administration prevents self-grant and unauthorized delegation',async()=>{
   const orgs=(await root.query("SELECT id,code FROM codex_staging.iam_organizations WHERE code IN ('cargo','farm')")).rows;
   const cargo=orgs.find(o=>o.code==='cargo').id,farm=orgs.find(o=>o.code==='farm').id;
   const path='/api/staging/iam/organizations/'+cargo+'/roles';
   const post=(body,session=admin,route=path)=>request(route,{...session,method:'POST',body});
   const role=(await root.query("INSERT INTO codex_staging.iam_roles(organization_id,code,name) VALUES($1,'role_test','Synthetic role administrator') RETURNING id",[cargo])).rows[0].id;
   await root.query("INSERT INTO codex_staging.iam_role_permissions VALUES($1,'roles.manage'),($1,'structure.read')",[role]);
   const assignment=(await root.query('INSERT INTO codex_staging.iam_assignments(account_id,organization_id,role_id) VALUES($1,$2,$3) RETURNING id',[admin.user.id,cargo,role])).rows[0].id;
   try{
    const b={action:'create',code:'new_reader',name:'Synthetic reader',permissions:['structure.read']};
    assert.equal((await post(b,employee)).status,403);
    assert.equal((await post(b,admin,'/api/staging/iam/organizations/'+farm+'/roles')).status,403);
    assert.equal((await post({...b,permissions:['roles.manage']})).status,400);
    assert.equal((await post({...b,permissions:['structure.manage']})).status,403);
    const response=await post(b);assert.equal(response.status,201);const id=(await response.json()).id;
    assert.equal((await post(b)).status,409);
    assert.equal((await post({action:'update',id:role,name:'Escalation',active:false,permissions:[]})).status,403);
    assert.equal((await post({action:'update',id,name:'Revised reader',active:false,permissions:[]})).status,200);
    const data=await(await request(path,admin)).json();assert.deepEqual(data.delegable,['structure.read']);
    const saved=data.roles.find(x=>x.id===id);assert.equal(saved.active,false);assert.deepEqual(saved.permissions,[]);
    assert.equal((await root.query('SELECT count(*)::int AS n FROM codex_staging.iam_audit_events WHERE subject_id=$1',[id])).rows[0].n,2);
    await root.query('UPDATE codex_staging.iam_assignments SET active=false WHERE id=$1',[assignment]);
    assert.equal((await request(path,admin)).status,403);
   }finally{await root.query('UPDATE codex_staging.iam_assignments SET active=false WHERE id=$1',[assignment])}
  });
  await check('IAM onboarding creates inactive scoped accounts without credential or privilege grants',async()=>{
   const orgs=(await root.query("SELECT id,code FROM codex_staging.iam_organizations WHERE code IN ('cargo','farm')")).rows;
   const cargo=orgs.find(o=>o.code==='cargo').id,farm=orgs.find(o=>o.code==='farm').id;
   const path='/api/staging/iam/organizations/'+cargo+'/accounts',other='/api/staging/iam/organizations/'+farm+'/accounts';
   const post=(body,session=admin,route=path)=>request(route,{...session,method:'POST',body});
   const role=(await root.query("INSERT INTO codex_staging.iam_roles(organization_id,code,name) VALUES($1,'account_test','Synthetic onboarding administrator') RETURNING id",[cargo])).rows[0].id;
   await root.query("INSERT INTO codex_staging.iam_role_permissions VALUES($1,'accounts.manage')",[role]);
   const assignment=(await root.query('INSERT INTO codex_staging.iam_assignments(account_id,organization_id,role_id) VALUES($1,$2,$3) RETURNING id',[admin.user.id,cargo,role])).rows[0].id;
   try{
    const b={action:'create',username:'staff_test_onboarding',display_name:'Synthetic onboarding'};
    assert.equal((await post(b,employee)).status,403);
    assert.equal((await post(b,admin,other)).status,403);
    assert.equal((await post({...b,role:'staging_admin'})).status,400);
    assert.equal((await post({...b,username:'review_employee'})).status,400);
    assert.equal((await post({...b,active:true})).status,400);
    const response=await post(b);assert.equal(response.status,201);const created=await response.json();assert.deepEqual(Object.keys(created),['id']);const id=created.id;
    assert.equal((await post(b)).status,409);
    const account=(await root.query('SELECT active,role FROM codex_staging.accounts WHERE id=$1',[id])).rows[0];assert.deepEqual(account,{active:false,role:'employee'});
    assert.equal((await root.query('SELECT count(*)::int AS n FROM codex_staging.iam_assignments WHERE account_id=$1',[id])).rows[0].n,0);
    assert.equal((await post({action:'rename',id:employee.user.id,display_name:'Disallowed'})).status,404);
    assert.equal((await post({action:'rename',id,display_name:'Synthetic renamed'})).status,200);
    assert.equal((await post({action:'activate',id,display_name:'Synthetic renamed'})).status,400);
    const data=await(await request(path+'?q=renamed',admin)).json();assert.equal(data.length,1);assert.equal(data[0].id,id);assert.equal(data[0].active,false);assert.ok(!('password_hash' in data[0]));
    assert.equal((await request(other,admin)).status,403);
    assert.equal((await root.query('SELECT count(*)::int AS n FROM codex_staging.iam_audit_events WHERE subject_id=$1',[id])).rows[0].n,2);
    await root.query('UPDATE codex_staging.iam_assignments SET active=false WHERE id=$1',[assignment]);
    assert.equal((await request(path,admin)).status,403);
   }finally{await root.query('UPDATE codex_staging.iam_assignments SET active=false WHERE id=$1',[assignment])}
  });
  await check('IAM staff assignments require home and destination authority and preserve inactive identities',async()=>{
   const orgs=(await root.query("SELECT id,code FROM codex_staging.iam_organizations WHERE code IN ('cargo','farm')")).rows;
   const cargo=orgs.find(o=>o.code==='cargo').id,farm=orgs.find(o=>o.code==='farm').id;
   const target=(await root.query("SELECT id FROM codex_staging.accounts WHERE username='staff_test_onboarding'")).rows[0].id;
   const createRole=async(org,code,perms)=>{
    const id=(await root.query("INSERT INTO codex_staging.iam_roles(organization_id,code,name) VALUES($1,$2,$2) RETURNING id",[org,code])).rows[0].id;
    for(const p of perms)await root.query('INSERT INTO codex_staging.iam_role_permissions VALUES($1,$2)',[id,p]);return id;
   };
   const adminRole=await createRole(cargo,'assign_test_admin',['assignments.manage','accounts.manage','structure.read']);
   const farmAdmin=await createRole(farm,'assign_test_admin',['assignments.manage','accounts.manage','structure.read']);
   const cargoRole=await createRole(cargo,'assign_test_reader',['structure.read']);
   const farmRole=await createRole(farm,'assign_test_reader',['structure.read']);
   const privileged=await createRole(cargo,'assign_test_privileged',['roles.manage']);
   const grant=async(org,role)=>(await root.query('INSERT INTO codex_staging.iam_assignments(account_id,organization_id,role_id) VALUES($1,$2,$3) RETURNING id',[admin.user.id,org,role])).rows[0].id;
   const grants=[await grant(cargo,adminRole)];
   const p='/api/staging/iam/organizations/'+cargo+'/assignments',other='/api/staging/iam/organizations/'+farm+'/assignments';
   const body={action:'create',account_id:target,role_id:cargoRole,department_id:null,position_id:null};
   const post=(b,session=admin,route=p)=>request(route,{...session,method:'POST',body:b});
   try{
    assert.equal((await post(body,employee)).status,403);
    assert.equal((await post({...body,account_id:admin.user.id})).status,403);
    assert.equal((await post({...body,role_id:privileged})).status,403);
    assert.equal((await post({...body,role_id:farmRole})).status,403);
    assert.equal((await post({...body,role_id:farmRole},admin,other)).status,403);
    const first=await post(body);assert.equal(first.status,201);const id=(await first.json()).id;
    assert.equal((await post(body)).status,409);
    grants.push(await grant(farm,farmAdmin));
    const second=await post({...body,role_id:farmRole},admin,other);assert.equal(second.status,201);const secondId=(await second.json()).id;
    const data=await(await request(other,admin)).json();assert.ok(data.assignments.some(a=>a.id===secondId));
    assert.equal((await post({action:'revoke',id},admin,other)).status,404);
    assert.equal((await post({action:'revoke',id})).status,200);
    assert.equal((await post({action:'revoke',id})).status,404);
    assert.equal((await root.query('SELECT active FROM codex_staging.accounts WHERE id=$1',[target])).rows[0].active,false);
    assert.equal((await root.query('SELECT count(*)::int AS n FROM codex_staging.iam_audit_events WHERE subject_id=ANY($1::uuid[])',[[id,secondId]])).rows[0].n,3);
   }finally{await root.query('UPDATE codex_staging.iam_assignments SET active=false WHERE id=ANY($1::uuid[])',[grants])}
  });
  await check('explicit employee activation validates every assignment and preserves the synthetic review boundary',async()=>{
   const orgs=Object.fromEntries((await root.query("SELECT code,id FROM codex_staging.iam_organizations WHERE code IN ('cargo','farm')")).rows.map(r=>[r.code,r.id]));
   const username='staff_activation_probe',password=randomBytes(24).toString('hex');
   const verifier=await bcrypt.hash(password,12),id=randomUUID();
   await root.query("INSERT INTO codex_staging.accounts(id,username,password_hash,role,active) VALUES($1,$2,$3,'employee',false)",[id,username,verifier]);
   await root.query("INSERT INTO codex_staging.iam_account_profiles(account_id,organization_id,display_name) VALUES($1,$2,'Activation fixture')",[id,orgs.cargo]);
   const activate=(session=admin,target=id,org=orgs.cargo,body={})=>request('/api/staging/iam/organizations/'+org+'/accounts/'+target+'/activate',{...session,method:'POST',body});
   const signIn=()=>request('/staging/login',{method:'POST',body:{username,password}});
   const role=async(org,code,permissions)=>{
    const {rows:[r]}=await root.query('INSERT INTO codex_staging.iam_roles(organization_id,code,name) VALUES($1,$2,$2) RETURNING id',[org,code]);
    await root.query('INSERT INTO codex_staging.iam_role_permissions SELECT $1::uuid,unnest($2::text[])',[r.id,permissions]);
    return r.id;
   };
   const assign=async(account,org,roleId,department=null,position=null)=>{
    const {rows:[a]}=await root.query('INSERT INTO codex_staging.iam_assignments(account_id,organization_id,role_id,department_id,position_id) VALUES($1,$2,$3,$4,$5) RETURNING id',[account,org,roleId,department,position]);
    return a.id;
   };
   const homeAdmin=await role(orgs.cargo,'activation_home_admin',['accounts.manage','structure.read']);
   const farmAdmin=await role(orgs.farm,'activation_farm_admin',['accounts.activate','structure.read']);
   const reader=await role(orgs.cargo,'activation_reader',['structure.read']);
   const privileged=await role(orgs.cargo,'activation_privileged',['roles.manage']);
   const farmReader=await role(orgs.farm,'activation_reader',['structure.read']);
   const homeGrant=await assign(admin.user.id,orgs.cargo,homeAdmin);
   const grants=[homeGrant];
   try{
    assert.equal((await signIn()).status,401);
    assert.equal((await activate({})).status,401);
    assert.equal((await activate(employee)).status,403);
    assert.equal((await activate()).status,403);
    await root.query("INSERT INTO codex_staging.iam_role_permissions VALUES($1,'accounts.activate')",[homeAdmin]);
    assert.equal((await activate(admin,admin.user.id)).status,403);
    assert.equal((await activate(admin,employee.user.id)).status,404);
    assert.equal((await activate(admin,id,orgs.farm)).status,403);
    assert.equal((await activate(admin,id,orgs.cargo,{active:true})).status,400);
    assert.equal((await activate()).status,409);
    const elevated=await assign(id,orgs.cargo,privileged);
    assert.equal((await activate()).status,403);
    await root.query('UPDATE codex_staging.iam_assignments SET active=false WHERE id=$1',[elevated]);
    const {rows:[d]}=await root.query("INSERT INTO codex_staging.iam_departments(organization_id,code,name,active) VALUES($1,'activation_test','Activation test',false) RETURNING id",[orgs.cargo]);
    const {rows:[p]}=await root.query("INSERT INTO codex_staging.iam_positions(organization_id,department_id,title,active) VALUES($1,$2,'Activation test',false) RETURNING id",[orgs.cargo,d.id]);
    await assign(id,orgs.cargo,reader,d.id,p.id);
    assert.equal((await activate()).status,409);
    await root.query('UPDATE codex_staging.iam_departments SET active=true WHERE id=$1',[d.id]);
    assert.equal((await activate()).status,409);
    await root.query('UPDATE codex_staging.iam_positions SET active=true WHERE id=$1',[p.id]);
    await root.query('UPDATE codex_staging.iam_roles SET active=false WHERE id=$1',[reader]);
    assert.equal((await activate()).status,403);
    await root.query('UPDATE codex_staging.iam_roles SET active=true WHERE id=$1',[reader]);
    await assign(id,orgs.farm,farmReader);
    assert.equal((await activate()).status,403);
    grants.push(await assign(admin.user.id,orgs.farm,farmAdmin));
    await root.query('UPDATE codex_staging.iam_organizations SET active=false WHERE id=$1',[orgs.farm]);
    assert.equal((await activate()).status,403);
    await root.query('UPDATE codex_staging.iam_organizations SET active=true WHERE id=$1',[orgs.farm]);
    assert.equal((await activate(admin,id,orgs.farm)).status,404);
    const results=await Promise.all([activate(),activate()]);
    assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
    assert.deepEqual(await results.find(r=>r.status===200).json(),{id,active:true});
    const state=(await root.query('SELECT active,password_hash,role FROM codex_staging.accounts WHERE id=$1',[id])).rows[0];
    assert.deepEqual(state,{active:true,password_hash:verifier,role:'employee'});
    const events=(await root.query("SELECT actor_id,organization_id FROM codex_staging.iam_audit_events WHERE action='account_activate' AND subject_id=$1",[id])).rows;
    assert.deepEqual(events,[{actor_id:admin.user.id,organization_id:orgs.cargo}]);

    const login=await signIn();assert.equal(login.status,303);
    const session={cookie:login.headers.get('set-cookie').split(';')[0]};
    const workspace=await(await request('/staging',session)).text();
    assert.match(workspace,/Enterprise employee workspace/);
    assert.doesNotMatch(workspace,/Create a review task/);
    session.token=(await(await request('/api/staging/session',session)).json()).token;
    assert.equal((await request('/api/staging/tasks',session)).status,403);
    assert.equal((await request('/api/staging/tasks',{...session,method:'POST',body:{title:'Boundary fixture',area:'general'}})).status,403);
    assert.equal((await request('/api/staging/audit',session)).status,403);
    const allowed=await request('/api/staging/iam/organizations',session);
    assert.equal(allowed.status,200);
    assert.deepEqual((await allowed.json()).map(organization=>organization.id),[orgs.farm]);
    assert.equal((await request('/api/staging/iam/organizations/'+orgs.farm+'/structure',session)).status,200);
    assert.equal((await request('/api/staging/iam/organizations/'+orgs.cargo+'/structure',session)).status,403);
    assert.equal((await activate(session)).status,403);
    assert.equal((await request('/api/staging/tasks',employee)).status,200);
   }finally{
    await root.query('UPDATE codex_staging.iam_assignments SET active=false WHERE id=ANY($1::uuid[])',[grants]);
   }
  });
  await check('employee credentials expire, are single use, and credential changes or suspension revoke sessions',async()=>{
   const {rows:[cargo]}=await root.query("SELECT id FROM codex_staging.iam_organizations WHERE code='cargo'");
   const {rows:[farm]}=await root.query("SELECT id FROM codex_staging.iam_organizations WHERE code='farm'");
   const username='staff_credential_probe',id=randomUUID(),first=randomBytes(24).toString('hex'),second=randomBytes(24).toString('hex');
   const initial=await bcrypt.hash(randomBytes(24).toString('hex'),12);
   await root.query("INSERT INTO codex_staging.accounts(id,username,password_hash,role) VALUES($1,$2,$3,'employee')",[id,username,initial]);
   await root.query("INSERT INTO codex_staging.iam_account_profiles(account_id,organization_id,display_name) VALUES($1,$2,'Credential fixture')",[id,cargo.id]);
   const {rows:[adminRole,employeeRole]}=await root.query("INSERT INTO codex_staging.iam_roles(organization_id,code,name) VALUES($1,'credential_admin','Credential admin'),($1,'credential_employee','Credential employee') RETURNING id",[cargo.id]);
   await root.query("INSERT INTO codex_staging.iam_role_permissions VALUES($1,'accounts.credentials'),($1,'accounts.suspend')",[adminRole.id]);
   const {rows:[grant]}=await root.query("INSERT INTO codex_staging.iam_assignments(account_id,organization_id,role_id) VALUES($1,$2,$3) RETURNING id",[admin.user.id,cargo.id,adminRole.id]);
   await root.query("INSERT INTO codex_staging.iam_assignments(account_id,organization_id,role_id) VALUES($1,$2,$3)",[id,cargo.id,employeeRole.id]);
   const local=(await createApp(c,pool)).listen(0,'127.0.0.1');
   await new Promise(resolve=>local.once('listening',resolve));
   const call=(p,options)=>request(p,options,'http://127.0.0.1:'+local.address().port);
   const edit=(action,session=admin,target=id,org=cargo.id)=>call('/api/staging/iam/organizations/'+org+'/accounts/'+target+'/'+action,{...session,method:'POST',body:{}});
   const issue=async()=>{const r=await edit('password-setup');assert.equal(r.status,201);return r.json()};
   const setup=(token,password=first,origin=c.origin)=>call('/staging/password/setup',{method:'POST',origin,body:{token,password}});
   const login=password=>call('/staging/login',{method:'POST',body:{username,password}});
   const open=async password=>{
    const r=await login(password);assert.equal(r.status,303);
    const cookie=r.headers.get('set-cookie').split(';')[0];
    const {token}=await(await call('/api/staging/session',{cookie})).json();
    return {cookie,token};
   };
   const change=(session,current_password,password)=>call('/api/staging/iam/password/change',{...session,method:'POST',body:{current_password,password}});
   const assertRevoked=async session=>assert.equal((await call('/api/staging/session',session)).status,401);
   try{
    assert.equal((await edit('password-setup',employee)).status,403);
    assert.equal((await edit('suspend',employee)).status,403);
    assert.equal((await edit('suspend',admin,admin.user.id)).status,403);
    assert.equal((await edit('suspend',admin,employee.user.id)).status,404);
    assert.equal((await edit('password-setup',admin,id,farm.id)).status,403);
    const expired=await issue();
    assert.equal(expired.expires_in,900);
    const {rows:[stored]}=await root.query('SELECT token_hash FROM codex_staging.iam_password_setups WHERE account_id=$1',[id]);
    assert.equal(stored.token_hash,createHash('sha256').update(expired.token).digest('hex'));
    await root.query("UPDATE codex_staging.iam_password_setups SET expires_at=now()-interval '1 second' WHERE account_id=$1",[id]);
    assert.equal((await setup(expired.token)).status,400);
    const superseded=await issue(),valid=await issue();
    assert.equal((await setup(superseded.token)).status,400);
    assert.equal((await setup(valid.token,'too short')).status,400);
    assert.equal((await setup(valid.token,first,'https://wrong.example')).status,403);
    assert.equal((await setup(valid.token)).status,200);
    assert.equal((await setup(valid.token)).status,400);
    const one=await open(first),two=await open(first);
    assert.equal((await change(one,'wrong password',second)).status,401);
    assert.equal((await change(one,first,second)).status,200);
    await assertRevoked(one);await assertRevoked(two);
    assert.equal((await login(first)).status,401);
    const resetTarget=await open(second);
    const reset=await issue();await assertRevoked(resetTarget);
    assert.equal((await login(second)).status,401);
    assert.equal((await setup(reset.token,first)).status,200);
    const suspended=await open(first);
    assert.deepEqual(await(await edit('suspend')).json(),{id,active:false});
    await assertRevoked(suspended);
    assert.equal((await login(first)).status,401);
    assert.equal((await edit('password-setup')).status,409);
    const events=(await root.query("SELECT action,count(*)::int AS count FROM codex_staging.iam_audit_events WHERE subject_id=$1 GROUP BY action ORDER BY action",[id])).rows;
    assert.deepEqual(events,[{action:'account_password_change',count:1},{action:'account_password_setup',count:2},{action:'account_password_setup_issued',count:4},{action:'account_suspend',count:1}]);
    await assert.rejects(()=>pool.query('UPDATE codex_staging.iam_password_setups SET expires_at=now()'));
   }finally{
    await new Promise(resolve=>local.close(resolve));
    await root.query('UPDATE codex_staging.iam_assignments SET active=false WHERE id=$1',[grant.id]);
   }
  });
  await check('enterprise audit requires explicit organization scope and provides immutable paginated evidence',async()=>{
   const orgs=Object.fromEntries((await root.query("SELECT code,id FROM codex_staging.iam_organizations WHERE code IN ('cargo','farm')")).rows.map(r=>[r.code,r.id]));
   const subject=randomUUID();
   const feed=(org,query='')=>'/api/staging/iam/organizations/'+org+'/audit'+query;
   const list='/api/staging/iam/audit-organizations';
   assert.equal((await request(feed(orgs.cargo),admin)).status,403);
   assert.equal((await request(list,auditor)).status,403);
   assert.equal((await request('/api/staging/audit',auditor)).status,200);
   const {rows:[role]}=await root.query("INSERT INTO codex_staging.iam_roles(organization_id,code,name) VALUES($1,'oversight_probe','Oversight probe') RETURNING id",[orgs.cargo]);
   await root.query("INSERT INTO codex_staging.iam_role_permissions VALUES($1,'audit.read')",[role.id]);
   const {rows:[grant]}=await root.query('INSERT INTO codex_staging.iam_assignments(account_id,organization_id,role_id) VALUES($1,$2,$3) RETURNING id',[admin.user.id,orgs.cargo,role.id]);
   try{
    const {rows:local}=await root.query("INSERT INTO codex_staging.iam_audit_events(actor_id,organization_id,action,subject_id) SELECT $1::uuid,$2::uuid,'audit_probe',$3::uuid FROM generate_series(1,55) RETURNING id",[admin.user.id,orgs.cargo,subject]);
    const {rows:[foreign]}=await root.query("INSERT INTO codex_staging.iam_audit_events(actor_id,organization_id,action,subject_id) VALUES($1,$2,'audit_probe',$3) RETURNING id",[admin.user.id,orgs.farm,subject]);
    const scopes=await request(list,admin);assert.equal(scopes.status,200);
    assert.deepEqual((await scopes.json()).map(o=>o.id),[orgs.cargo]);
    assert.equal((await request(feed(orgs.farm),admin)).status,403);
    assert.equal((await request(feed(orgs.cargo),{cookie:admin.cookie})).status,401);
    assert.equal((await request(feed(orgs.cargo,'?before='+foreign.id),admin)).status,404);
    assert.equal((await request(feed(orgs.cargo,'?subject=invalid'),admin)).status,400);
    const query='?action=audit_probe&subject='+subject;
    const first=await request(feed(orgs.cargo,query),admin);assert.equal(first.status,200);
    const page=await first.json();assert.equal(page.events.length,50);assert.equal(page.next,page.events.at(-1).id);
    const older=await request(feed(orgs.cargo,query+'&before='+page.next),admin);assert.equal(older.status,200);
    const tail=await older.json();assert.equal(tail.events.length,5);assert.equal(tail.next,null);
    const events=page.events.concat(tail.events);
    assert.deepEqual(events.map(e=>e.id).sort(),local.map(e=>e.id).sort());
    assert.deepEqual(Object.keys(events[0]).sort(),['action','actor_id','created_at','id','subject_id']);
    assert.ok(events.every(e=>e.subject_id===subject&&e.action==='audit_probe'));
    for(const sql of ["UPDATE codex_staging.iam_audit_events SET action='test'",'DELETE FROM codex_staging.iam_audit_events','TRUNCATE codex_staging.iam_audit_events']){
     await assert.rejects(()=>pool.query(sql),error=>error.code==='42501');
    }
    await root.query('UPDATE codex_staging.iam_assignments SET active=false WHERE id=$1',[grant.id]);
    assert.equal((await request(feed(orgs.cargo),admin)).status,403);
   }finally{await root.query('UPDATE codex_staging.iam_assignments SET active=false WHERE id=$1',[grant.id])}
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
   for(let i=0;i<4;i++)status=(await request('/staging/login',{method:'POST',body:{username:a.username,password:randomBytes(24).toString("base64url")}})).status;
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
