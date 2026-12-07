import express from'express';
import jwt from'jsonwebtoken';
import bcrypt from'bcrypt';
import{randomBytes,createHash,randomUUID}from'node:crypto';
import{readFile}from'node:fs/promises';
import path from'node:path';
import{fileURLToPath}from'node:url';
import{ready}from'./database.mjs';
import{merchandiseRfqs}from'./merchandise-rfqs.mjs';
import{merchandiseOrders}from'./merchandise-orders.mjs';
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
 app.use('/api/merchandise/review/quotes',express.json({limit:'64kb'}));
 app.use(express.json({limit:'8kb'}));app.use(express.urlencoded({extended:false,limit:'8kb'}));
 app.get('/health/live',(_req,res)=>res.json({status:'live'}));
 app.get('/health/ready',wrap(async(_req,res)=>{try{const permit=verifyIsolation?await verifyIsolation():null;await ready(pool,migrationDirectory);if(permit)res.set('X-Codex-Isolation-Generation',permit.generation);res.json({status:'ready'})}catch{res.status(503).json({status:'not_ready'})}}));
 app.use('/staging-assets',express.static(fileURLToPath(new URL('./assets/',import.meta.url)),{fallthrough:false,cacheControl:false,index:false}));
 app.get('/staging/login',(_req,res)=>res.type('html').send(page('Staging sign in','<p>Synthetic accounts only. Legacy ERP writes, payments, email and external integrations are disabled.</p><form method="post" action="/staging/login"><label>Username<input name="username" autocomplete="username" required maxlength="80"></label><label>Password<input type="password" name="password" autocomplete="current-password" required maxlength="72"></label><button>Sign in</button></form>')));
 app.post('/staging/login',wrap(async(req,res)=>{
  const key=req.socket.remoteAddress||'unknown',now=Date.now();for(const[k,v]of attempts)if(v.until<now)attempts.delete(k);
  const a=attempts.get(key)||{count:0,until:now+900000};if(a.count>=10||attempts.size>=1000)return res.status(429).json({error:'Try again later'});a.count++;attempts.set(key,a);
  const username=typeof req.body.username==='string'?req.body.username:'',password=typeof req.body.password==='string'?req.body.password:'';
  const{rows:[account]}=await pool.query('SELECT * FROM codex_staging.accounts WHERE username=$1',[username.slice(0,80)]);
  const valid=await bcrypt.compare(Buffer.byteLength(password)<=72?password:'',account?.password_hash||dummyHash);
  if(!valid||!account?.active)return res.status(401).json({error:'Invalid credentials'});
  const token=randomBytes(32).toString('base64url');
  await pool.query('DELETE FROM codex_staging.sessions WHERE expires_at<now()');
  await pool.query("INSERT INTO codex_staging.sessions VALUES($1,$2,$3,now()+($4 * interval '1 second'))",[hash(token),account.id,hash(account.password_hash),c.ttl]);
  await pool.query('INSERT INTO codex_staging.audit_events(actor_id,action) VALUES($1,$2)',[account.id,'login']);
  res.cookie(cookieName,token,{...cookieOptions,maxAge:c.ttl*1000});res.redirect(303,'/staging');
 }));
 app.use(wrap(async(req,res,next)=>{
  const token=req.headers.cookie?.split(';').map(s=>s.trim()).find(s=>s.startsWith(cookieName+'='))?.slice(cookieName.length+1);
  if(token&&/^[\w-]{43}$/.test(token)){
   const{rows:[a]}=await pool.query('SELECT a.*,s.token_hash,s.credential_tag FROM codex_staging.sessions s JOIN codex_staging.accounts a ON a.id=s.account_id WHERE s.token_hash=$1 AND s.expires_at>now() AND a.active',[hash(token)]);
   if(a&&a.credential_tag===hash(a.password_hash))req.account=a;
  }
  if(!req.account)return req.path.startsWith('/api/')?res.status(401).json({error:'Staging session required'}):res.redirect(303,'/staging/login');
  next();
 }));
 app.post('/staging/logout',wrap(async(req,res)=>{await pool.query('DELETE FROM codex_staging.sessions WHERE token_hash=$1',[req.account.token_hash]);res.clearCookie(cookieName,cookieOptions);res.redirect(303,'/staging/login')}));
 app.get('/staging',(_req,res)=>res.type('html').send(page('Synthetic review workspace','<p>This candidate supports deployment and role-workflow review. Full enterprise modules remain under rehabilitation. Payments, email and external integrations are disabled.</p><nav><a href="/">Inspect website</a><a href="/general-merchandise?review=orders">Merchandise test orders</a><a href="/general-merchandise?review=quotes">Merchandise quote requests</a><form method="post" action="/staging/logout"><button>Sign out</button></form></nav><p id="identity"></p><form id="task-form"><h2>Create a review task</h2><label>Title<input id="title" required maxlength="160"></label><label>Area<select id="area"><option>general</option><option>finance</option><option>hr</option><option>catering</option></select></label><button>Create synthetic task</button></form><p id="message" role="status"></p><section id="tasks"></section><script src="/staging-assets/workspace.js" defer></script>')));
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
 const areaFor={finance_reviewer:'finance',hr_manager:'hr',catering_manager:'catering'};
 app.get('/api/staging/tasks',wrap(async(req,res)=>{
  const a=req.account;const{rows}=await pool.query('SELECT id,owner_id,area,title,status,approved_by FROM codex_staging.review_tasks WHERE $1 OR owner_id=$2 OR area=$3 ORDER BY created_at,id',[['staging_admin','auditor'].includes(a.role),a.id,areaFor[a.role]||'__none__']);res.json(rows);
 }));
 app.post('/api/staging/tasks',wrap(async(req,res)=>{
  const a=req.account,{title,area}=req.body;if(['auditor','merchandise_sales','merchandise_implementation'].includes(a.role))return res.sendStatus(403);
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
 app.get('/api/merchandise/catalog',wrap(async(_req,res)=>{
  const {rows:products}=await pool.query(`
   SELECT id,sku,name,coalesce(description,'') AS description,category,price,
     stock_quantity AS "stockQuantity",image_url AS "imageUrl",specifications
   FROM public.products WHERE status='active' ORDER BY name,id LIMIT 500
  `);
  res.json({success:true,products,checkoutEnabled:false});
 }));
 app.use('/api/merchandise/review/quotes',merchandiseRfqs(pool));
 app.use('/api/merchandise/review/orders',merchandiseOrders(pool));
 app.use('/api',(_req,res)=>res.status(503).json({error:'Legacy ERP and external integrations are disabled in this staging candidate',code:'STAGING_QUARANTINE'}));
 app.get(['/merchandise-account','/merchant-login','/order-tracking','/tgm-enterprise-login'],(_req,res)=>res.redirect(303,'/general-merchandise?review=orders'));
 app.get(['/admin-login','/farm/login','/catering/ops/login','/saas/login'],(_req,res)=>res.redirect(303,'/staging'));
 app.use(express.static(publicDirectory,{index:false,fallthrough:true,cacheControl:false,dotfiles:'deny'}));
 app.get('*',wrap(async(_req,res)=>{let html=await readFile(path.join(publicDirectory,'index.html'),'utf8');html=html.replace('<html','<html data-codex-staging="true"');html=html.replace('<head>','<head><link rel="stylesheet" href="/staging-assets/website.css"><script src="/staging-assets/browser-guard.js"></script>');html=html.replace('<body>','<body><aside class="codex-staging-notice" data-codex-fallback-notice role="note" aria-label="Codex staging notice">Codex staging: synthetic review only. <a href="/staging">Review workspace</a>. Enterprise modules and external integrations remain disabled.</aside>');res.type('html').send(html)}));
 app.use((err,_req,res,_next)=>{const status=[400,413].includes(err.status)?err.status:503;console.error(JSON.stringify({event:'staging_request_failed',status}));res.status(status).json({error:status===413?'Request is too large':status===400?'Invalid request':'Staging service unavailable'})});
 return app;
}
