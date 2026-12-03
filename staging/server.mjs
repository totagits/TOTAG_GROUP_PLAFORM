import express from'express';
import jwt from'jsonwebtoken';
import bcrypt from'bcrypt';
import{randomBytes,createHash,randomUUID}from'node:crypto';
import{readFile}from'node:fs/promises';
import path from'node:path';
import{fileURLToPath}from'node:url';
import{ready}from'./database.mjs';
import{registerPasswordSetup,registerStructureRoutes}from'./iam-structure.mjs';
const hash=v=>createHash('sha256').update(v).digest('hex');
const cookieName='__Host-totag-codex-session';
const cookieOptions={httpOnly:true,secure:true,sameSite:'strict',path:'/'};
const page=(title,body)=>'<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+title+' | TOTAG Codex</title><link rel="stylesheet" href="/staging-assets/style.css"><body><header>TOTAG Enterprise Platform — Codex Edition</header><main><h1>'+title+'</h1>'+body+'</main></body></html>';
export async function createApp(c,pool,{publicDirectory=path.resolve('dist/public'),migrationDirectory,verifyIsolation}={}){
 const app=express();app.disable('x-powered-by');app.set('trust proxy',false);
 const dummyHash=await bcrypt.hash(randomBytes(32).toString('hex'),12);const attempts=new Map();
 const wrap=fn=>(req,res,next)=>Promise.resolve(fn(req,res,next)).catch(next);
 app.use((req,res,next)=>{
  // no-referrer makes native form POST Origin opaque (null), including same-site login.
  // Keep cross-origin referrers private while preserving exact-origin CSRF checks.
  res.set({'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'same-origin','X-Frame-Options':'DENY','Strict-Transport-Security':'max-age=31536000','Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; font-src 'self' data:; frame-src 'none'; object-src 'none'; base-uri 'self'; form-action 'self'; worker-src 'none'; frame-ancestors 'none'"});
  if(req.headers.origin&&req.headers.origin!==c.origin)return res.status(403).json({error:'Origin denied'});
  if(req.headers.origin===c.origin)res.set({'Access-Control-Allow-Origin':c.origin,'Access-Control-Allow-Credentials':'true','Vary':'Origin','Access-Control-Allow-Headers':'Authorization, Content-Type, X-Codex-Access-Token','Access-Control-Allow-Methods':'GET, POST, OPTIONS'});
  if(req.method==='OPTIONS')return res.sendStatus(204);
  if(!['GET','HEAD'].includes(req.method)&&req.headers.origin!==c.origin)return res.status(403).json({error:'Exact staging Origin required'});
  next();
 });
 app.use(express.json({limit:'8kb'}));app.use(express.urlencoded({extended:false,limit:'8kb'}));
 app.get('/health/live',(_req,res)=>res.json({status:'live'}));
 app.get('/health/ready',wrap(async(_req,res)=>{try{const permit=verifyIsolation?await verifyIsolation():null;await ready(pool,migrationDirectory);if(permit)res.set('X-Codex-Isolation-Generation',permit.generation);res.json({status:'ready'})}catch{res.status(503).json({status:'not_ready'})}}));
 app.use('/staging-assets',express.static(fileURLToPath(new URL('./assets/',import.meta.url)),{fallthrough:false,cacheControl:false,index:false}));
 app.get('/staging/login',(_req,res)=>res.type('html').send(page('Staging sign in','<p>Legacy ERP writes, payments, email and external integrations are disabled.</p><p><a href="/staging/password/setup">Set or reset employee password</a></p><form method="post" action="/staging/login"><label>Username<input name="username" autocomplete="username" required maxlength="80"></label><label>Password<input type="password" name="password" autocomplete="current-password" required maxlength="72"></label><button>Sign in</button></form>')));
 app.get('/staging/password/setup',(_req,res)=>res.type('html').send(page('Set employee password','<form method="post" action="/staging/password/setup"><label>Setup code<input name="token" autocomplete="one-time-code" required minlength="43" maxlength="43"></label><label>New password<input type="password" name="password" autocomplete="new-password" required minlength="15" maxlength="72"></label><button>Save password</button></form>')));
 registerPasswordSetup(app,pool,wrap);
 app.post('/staging/login',wrap(async(req,res)=>{
  const key=req.socket.remoteAddress||'unknown',now=Date.now();for(const[k,v]of attempts)if(v.until<now)attempts.delete(k);
  const a=attempts.get(key)||{count:0,until:now+900000};if(a.count>=10||attempts.size>=1000)return res.status(429).json({error:'Try again later'});a.count++;attempts.set(key,a);
  const username=typeof req.body.username==='string'?req.body.username:'',password=typeof req.body.password==='string'?req.body.password:'';
  const{rows:[account]}=await pool.query('SELECT * FROM codex_staging.accounts WHERE username=$1',[username.slice(0,80)]);
  const valid=await bcrypt.compare(Buffer.byteLength(password)<=72?password:'',account?.password_hash||dummyHash);
  if(!valid||!account?.active)return res.status(401).json({error:'Invalid credentials'});
  const token=randomBytes(32).toString('base64url');
  await pool.query('DELETE FROM codex_staging.sessions WHERE expires_at<now()');
  const created=await pool.query(`INSERT INTO codex_staging.sessions
   SELECT $1,id,$3,now()+($4*interval '1 second') FROM codex_staging.accounts WHERE id=$2 AND password_hash=$5 AND active`,
   [hash(token),account.id,hash(account.password_hash),c.ttl,account.password_hash]);
  if(!created.rowCount)return res.status(401).json({error:'Invalid credentials'});
  await pool.query('INSERT INTO codex_staging.audit_events(actor_id,action) VALUES($1,$2)',[account.id,'login']);
  res.cookie(cookieName,token,{...cookieOptions,maxAge:c.ttl*1000});res.redirect(303,'/staging');
 }));
 app.use(wrap(async(req,res,next)=>{
  const token=req.headers.cookie?.split(';').map(s=>s.trim()).find(s=>s.startsWith(cookieName+'='))?.slice(cookieName.length+1);
  if(token&&/^[\w-]{43}$/.test(token)){
   const{rows:[a]}=await pool.query('SELECT a.*,s.token_hash,s.credential_tag,EXISTS(SELECT 1 FROM codex_staging.iam_account_profiles p WHERE p.account_id=a.id) AS enterprise_staff FROM codex_staging.sessions s JOIN codex_staging.accounts a ON a.id=s.account_id WHERE s.token_hash=$1 AND s.expires_at>now() AND a.active',[hash(token)]);
   if(a&&a.credential_tag===hash(a.password_hash))req.account=a;
  }
  if(!req.account)return req.path.startsWith('/api/')?res.status(401).json({error:'Staging session required'}):res.redirect(303,'/staging/login');
  next();
 }));
 app.post('/staging/logout',wrap(async(req,res)=>{await pool.query('DELETE FROM codex_staging.sessions WHERE token_hash=$1',[req.account.token_hash]);res.clearCookie(cookieName,cookieOptions);res.redirect(303,'/staging/login')}));
 app.get('/staging', (req,res,next)=>{
  if(!req.account.enterprise_staff)return next();
  return res.type('html').send(page('Enterprise employee workspace','<p>Restricted enterprise identity review. Access is determined by explicit organizational assignments. Operational ERP modules remain quarantined.</p><nav><a href="/">Inspect website</a><a href="/staging/iam">Authorized organization structure</a><a href="/staging/iam/audit">Administrative audit</a><form method="post" action="/staging/logout"><button>Sign out</button></form></nav>'));
 });
 app.get('/staging',(_req,res)=>res.type('html').send(page('Synthetic review workspace','<p>This candidate supports deployment and role-workflow review. Full enterprise modules remain under rehabilitation. Payments, email and external integrations are disabled.</p><nav><a href="/">Inspect website</a><a href="/staging/iam">Organization administration</a><a href="/staging/iam/roles">Role administration</a><a href="/staging/iam/accounts">Account administration</a><a href="/staging/iam/assignments">Staff assignments</a><a href="/staging/iam/audit">Administrative audit</a><form method="post" action="/staging/logout"><button>Sign out</button></form></nav><p id="identity"></p><form id="task-form"><h2>Create a review task</h2><label>Title<input id="title" required maxlength="160"></label><label>Area<select id="area"><option>general</option><option>finance</option><option>hr</option><option>catering</option></select></label><button>Create synthetic task</button></form><p id="message" role="status"></p><section id="tasks"></section><script src="/staging-assets/workspace.js" defer></script>')));
 app.get('/api/staging/session',(req,res)=>res.json({token:jwt.sign({token_use:'staging_access',sid:req.account.token_hash},c.secret,{algorithm:'HS256',subject:req.account.id,issuer:c.origin+'/staging',audience:'totag-codex-staging-api',expiresIn:c.ttl}),user:{id:req.account.id,username:req.account.username,role:req.account.role}}));
 app.use('/api/staging',(req,res,next)=>{
  try{const m=/^Bearer ([A-Za-z0-9_.-]+)$/i.exec(req.headers.authorization||'');
   const custom=req.headers['x-codex-access-token'];
   if(custom&&m)throw Error();
   const token=custom||m?.[1];if(typeof token!=='string'||!token||token.length>8192||!/^[A-Za-z0-9_.-]+$/.test(token))throw Error();
   const p=jwt.verify(token,c.secret,{algorithms:['HS256'],issuer:c.origin+'/staging',audience:'totag-codex-staging-api'});
   if(p.sub!==req.account.id||p.sid!==req.account.token_hash||p.token_use!=='staging_access'||!Number.isInteger(p.iat)||!Number.isInteger(p.exp)||p.exp-p.iat>c.ttl||p.iat>Math.floor(Date.now()/1000)+5)throw Error();next();
  }catch{res.status(401).json({error:'Staging bearer token required'})}
 });
 registerStructureRoutes(app,pool,wrap);
 app.get('/staging/iam',(_req,res)=>res.type('html').send(page('Enterprise organization administration','<p>Restricted staging review. Explicit organizational assignments are required. No legacy ERP access is granted.</p><nav><a href="/staging">Review workspace</a></nav><p id="iam-status" role="status"></p><label>Authorized organization<select id="iam-org" disabled></select></label><div id="iam-panel"></div><script src="/staging-assets/iam-structure.js" defer></script>')));
 app.get('/staging/iam/roles',(_req,res)=>res.type('html').send(page('Enterprise role administration','<p>Restricted staging review. Assigned and privileged roles are protected. Only authorized structure permissions can be delegated.</p><nav><a href="/staging">Review workspace</a><a href="/staging/iam">Organization administration</a></nav><p id="role-status" role="status"></p><label>Authorized organization<select id="role-org" disabled></select></label><div id="role-panel"></div><script src="/staging-assets/iam-roles.js" defer></script>')));
 app.get('/staging/iam/accounts',(_req,res)=>res.type('html').send(page('Enterprise account administration','<p>Manage employee accounts and credentials within your authorized organizations.</p><nav><a href="/staging">Review workspace</a><a href="/staging/iam">Organization administration</a><a href="/staging/iam/roles">Role administration</a></nav><p id="account-status" role="status"></p><label>Authorized organization<select id="account-org" disabled></select></label><form id="account-search-form"><label>Search staff<input id="account-search" maxlength="80"></label><button>Search</button></form><div id="account-panel"></div><script src="/staging-assets/iam-accounts.js" defer></script>')));
 app.get('/staging/iam/audit',(_req,res)=>res.type('html').send(page('Enterprise administrative audit','<nav><a href="/staging">Review workspace</a></nav><p id="audit-status" role="status"></p><form id="audit-filters"><label>Authorized organization<select id="audit-org" disabled></select></label><label>Action<input id="audit-action" maxlength="80" pattern="[a-z_]+"></label><label>Subject ID<input id="audit-subject" maxlength="36"></label><button id="audit-submit" disabled>Apply filters</button></form><div id="audit-events"></div><button id="audit-more" type="button" hidden>Load older events</button><script src="/staging-assets/iam-audit.js" defer></script>')));
 app.get('/staging/iam/assignments',(_req,res)=>res.type('html').send(page('Enterprise staff assignments','<p>Create onboarding assignments and transfer active employee assignments within your authorized organizations.</p><nav><a href="/staging">Review workspace</a><a href="/staging/iam/accounts">Account administration</a><a href="/staging/iam/roles">Role administration</a></nav><p id="assignment-status" role="status"></p><label>Destination organization<select id="assignment-org" disabled></select></label><div id="assignment-panel"></div><script src="/staging-assets/iam-assignments.js" defer></script>')));
 // Enterprise onboarding identities must never inherit synthetic review privileges.
 app.use(['/api/staging/tasks','/api/staging/audit'],(req,res,next)=>{
  if(req.account.enterprise_staff)return res.sendStatus(403);
  next();
 });
 const areaFor={finance_reviewer:'finance',hr_manager:'hr',catering_manager:'catering'};
 app.get('/api/staging/tasks',wrap(async(req,res)=>{
  const a=req.account;const{rows}=await pool.query('SELECT id,owner_id,area,title,status,approved_by FROM codex_staging.review_tasks WHERE $1 OR owner_id=$2 OR area=$3 ORDER BY created_at,id',[['staging_admin','auditor'].includes(a.role),a.id,areaFor[a.role]||'__none__']);res.json(rows);
 }));
 app.post('/api/staging/tasks',wrap(async(req,res)=>{
  const a=req.account,{title,area}=req.body;if(a.role==='auditor')return res.sendStatus(403);
  if(typeof title!=='string'||!title.trim()||title.length>160||!['general','finance','hr','catering'].includes(area))return res.sendStatus(400);
  if(!['staging_admin','employee'].includes(a.role)&&areaFor[a.role]!==area)return res.sendStatus(403);
  const id=randomUUID(),client=await pool.connect();
  try{await client.query('BEGIN');await client.query('INSERT INTO codex_staging.review_tasks(id,owner_id,area,title) VALUES($1,$2,$3,$4)',[id,a.id,area,title.trim()]);await client.query('INSERT INTO codex_staging.audit_events(actor_id,action,subject_id) VALUES($1,$2,$3)',[a.id,'task_created',id]);await client.query('COMMIT')}catch(e){await client.query('ROLLBACK');throw e}finally{client.release()}
  res.status(201).json({id});
 }));
 app.post('/api/staging/tasks/:id/:action',wrap(async(req,res)=>{
  if(!/^[a-f0-9-]{36}$/.test(req.params.id))return res.sendStatus(400);const client=await pool.connect();
  try{await client.query('BEGIN');const{rows:[task]}=await client.query('SELECT * FROM codex_staging.review_tasks WHERE id=$1 FOR UPDATE',[req.params.id]);
   const a=req.account,action=req.params.action;
   const allowed=task&&a.role!=='auditor'&&((action==='submit'&&task.owner_id===a.id&&task.status==='draft')||(action==='approve'&&task.owner_id!==a.id&&task.status==='submitted'&&(a.role==='staging_admin'||areaFor[a.role]===task.area)));
   if(!allowed){await client.query('ROLLBACK');return res.sendStatus(403)}
   await client.query('UPDATE codex_staging.review_tasks SET status=$1,approved_by=$2 WHERE id=$3',[action==='submit'?'submitted':'approved',action==='approve'?a.id:null,task.id]);
   await client.query('INSERT INTO codex_staging.audit_events(actor_id,action,subject_id) VALUES($1,$2,$3)',[a.id,'task_'+action,task.id]);await client.query('COMMIT');res.json({success:true});
  }catch(e){await client.query('ROLLBACK');throw e}finally{client.release()}
 }));
 app.get('/api/staging/audit',wrap(async(req,res)=>{if(!['staging_admin','auditor'].includes(req.account.role))return res.sendStatus(403);const{rows}=await pool.query('SELECT id,actor_id,action,subject_id,created_at FROM codex_staging.audit_events ORDER BY id DESC LIMIT 100');res.json(rows)}));
 app.use('/api',(_req,res)=>res.status(503).json({error:'Legacy ERP and external integrations are disabled in this staging candidate',code:'STAGING_QUARANTINE'}));
 app.get(['/admin-login','/farm/login','/catering/ops/login','/saas/login','/merchant-login','/tgm-enterprise-login'],(_req,res)=>res.redirect(303,'/staging'));
 app.use(express.static(publicDirectory,{index:false,fallthrough:true,cacheControl:false,dotfiles:'deny'}));
 app.get('*',wrap(async(_req,res)=>{let html=await readFile(path.join(publicDirectory,'index.html'),'utf8');html=html.replace('<html','<html data-codex-staging="true"');html=html.replace('<head>','<head><link rel="stylesheet" href="/staging-assets/website.css"><script src="/staging-assets/browser-guard.js"></script>');html=html.replace('<body>','<body><aside class="codex-staging-notice" data-codex-fallback-notice role="note" aria-label="Codex staging notice">Codex staging: synthetic review only. <a href="/staging">Review workspace</a>. Enterprise modules and external integrations remain disabled.</aside>');res.type('html').send(html)}));
 app.use((err,_req,res,_next)=>{const status=err.status===400?400:503;console.error(JSON.stringify({event:'staging_request_failed',status}));res.status(status).json({error:status===400?'Invalid request':'Staging service unavailable'})});
 return app;
}
