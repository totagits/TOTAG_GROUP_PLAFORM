// Disposable CI Nginx + Chromium. Never connects to the deployed staging host.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {spawn,spawnSync} from 'node:child_process';
import {randomBytes,randomUUID} from 'node:crypto';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import bcrypt from 'bcrypt';
import {createApp} from '../../staging/server.mjs';

test('Chromium native forms, real Nginx Basic, secure cookie and separate JWT header',{timeout:90000},async()=>{
 assert.ok(process.env.CODEX_PLAYWRIGHT_MODULE,'CI browser module must be explicitly supplied');
 const {chromium}=await import(pathToFileURL(process.env.CODEX_PLAYWRIGHT_MODULE));
 const dir=await mkdtemp(path.join(os.tmpdir(),'codex-nginx-'));
 const password=randomBytes(32).toString('base64url'),gate=randomBytes(32).toString('hex');
 const account={id:randomUUID(),username:'review_staging_admin',role:'staging_admin',active:true,password_hash:await bcrypt.hash(password,10)};
 let session,server,nginx,browser;const seen=[];
 const pool={async query(sql,values){
  if(sql.startsWith('SELECT * FROM codex_staging.accounts'))return {rows:values[0]===account.username?[account]:[]};
  if(sql.startsWith('INSERT INTO codex_staging.sessions')){
   if(values[1]!==account.id||values[4]!==account.password_hash||!account.active)return {rowCount:0};
   session={token_hash:values[0],credential_tag:values[2]};
   return {rowCount:1};
  }
  if(sql.startsWith('SELECT a.*,s.token_hash'))return {rows:session&&session.token_hash===values[0]?[{...account,...session}]:[]};
  return {rows:[]};
 }};
 try{
  const listener=net.createServer();await new Promise(r=>listener.listen(0,'127.0.0.1',r));const port=listener.address().port;await new Promise(r=>listener.close(r));
  const origin='https://codex-staging.invalid:'+port;
  const app=await createApp({origin,secret:randomBytes(48).toString('hex'),ttl:900},pool);
  server=http.createServer((req,res)=>{seen.push({path:req.url,origin:req.headers.origin,authorization:req.headers.authorization,token:!!req.headers['x-codex-access-token']});app(req,res)});
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const command=(name,args,input)=>{const r=spawnSync(name,args,{input,encoding:'utf8'});assert.equal(r.status,0,name+' fixture setup failed; output withheld');return r.stdout.trim()};
  command('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-keyout',dir+'/key.pem','-out',dir+'/cert.pem','-days','1','-subj','/CN=codex-staging.invalid']);
  const verifier=command('openssl',['passwd','-apr1','-stdin'],gate+'\n');
  await writeFile(dir+'/htpasswd','review:'+verifier+'\n',{mode:0o600});
  await writeFile(dir+'/upstream.conf','server 127.0.0.1:'+server.address().port+';\n');
  const location=await (await import('node:fs/promises')).readFile('scripts/codex/nginx/staging-location.conf','utf8');
  await writeFile(dir+'/location.conf',location);
  await writeFile(dir+'/nginx.conf',`pid ${dir}/nginx.pid; error_log ${dir}/error.log; events {} http { access_log off; client_body_temp_path ${dir}/body; proxy_temp_path ${dir}/proxy; upstream totag_codex_staging { include ${dir}/upstream.conf; } server { listen 127.0.0.1:${port} ssl; server_name codex-staging.invalid; ssl_certificate ${dir}/cert.pem; ssl_certificate_key ${dir}/key.pem; auth_basic "Synthetic staging"; auth_basic_user_file ${dir}/htpasswd; location = /baseline { proxy_pass http://totag_codex_staging/staging/login; proxy_hide_header Referrer-Policy; add_header Referrer-Policy no-referrer always; } location / { include ${dir}/location.conf; } } }`);
  command('nginx',['-t','-p',dir+'/','-c',dir+'/nginx.conf']);
  nginx=spawn('nginx',['-p',dir+'/','-c',dir+'/nginx.conf','-g','daemon off;'],{stdio:'ignore'});
  await new Promise((resolve,reject)=>{let count=0;const probe=()=>{if(nginx.exitCode!==null)return reject(Error('Fixture Nginx exited'));const s=net.connect(port,'127.0.0.1',()=>{s.destroy();resolve()});s.on('error',()=>{s.destroy();if(++count>50)reject(Error('Fixture Nginx unavailable'));else setTimeout(probe,100)})};probe()});
  browser=await chromium.launch({headless:true,args:['--no-proxy-server','--host-resolver-rules=MAP codex-staging.invalid 127.0.0.1']});
  const anonymous=await browser.newContext({ignoreHTTPSErrors:true});
  assert.equal((await anonymous.request.get('https://127.0.0.1:'+port+'/staging/login')).status(),401);
  await anonymous.close();
  const context=await browser.newContext({ignoreHTTPSErrors:true,httpCredentials:{username:'review',password:gate}});
  const page=await context.newPage();
  await page.goto(origin+'/baseline');await page.locator('[name=username]').fill(account.username);await page.locator('[name=password]').fill(password);
  const failed=page.waitForResponse(r=>r.url()===origin+'/staging/login'&&r.request().method()==='POST');await page.locator('button').click();
  assert.equal((await failed).status(),403);assert.equal(seen.findLast(r=>r.path==='/staging/login').origin,'null');
  const login=await page.goto(origin+'/staging/login');assert.equal(login.headers()['referrer-policy'],'same-origin');
  await page.locator('[name=username]').fill(account.username);await page.locator('[name=password]').fill(password);
  await Promise.all([page.waitForURL(origin+'/staging'),page.locator('button').click()]);
  assert.equal(seen.filter(r=>r.path==='/staging/login').findLast(r=>r.origin)?.origin,origin);
  await page.waitForFunction(()=>document.querySelector('#identity').textContent.includes('staging_admin'));
  await page.waitForFunction(()=>!document.querySelector('#message').textContent.includes('refused'));
  const cookies=await context.cookies();const cookie=cookies.find(c=>c.name==='__Host-totag-codex-session');
  assert.ok(cookie?.secure&&cookie.httpOnly);assert.equal(cookie.sameSite,'Strict');assert.ok(!cookie.domain.startsWith('.'));
  const result=await page.evaluate(async()=>{const s=await(await fetch('/api/staging/session')).json();return (await fetch('/api/staging/tasks',{headers:{'X-Codex-Access-Token':s.token}})).status});
  assert.equal(result,200);assert.ok(seen.some(r=>r.path==='/api/staging/tasks'&&r.token&&!r.authorization));
  for(const role of ['finance_reviewer','hr_manager','catering_manager','employee','auditor']){
   account.role=role;
   const reviewContext=await browser.newContext({ignoreHTTPSErrors:true,httpCredentials:{username:'review',password:gate}});
   try{
    const reviewPage=await reviewContext.newPage();await reviewPage.goto(origin+'/staging/login');
    await reviewPage.locator('[name=username]').fill(account.username);await reviewPage.locator('[name=password]').fill(password);
    await Promise.all([reviewPage.waitForURL(origin+'/staging'),reviewPage.locator('button').click()]);
    await reviewPage.waitForFunction(role=>document.querySelector('#identity').textContent.includes(role),role);
    if(role==='auditor')assert.ok(await reviewPage.locator('#task-form').isHidden());
    else{
     assert.ok(await reviewPage.locator('#task-form').isVisible());
     const options=await reviewPage.locator('#area option').evaluateAll(nodes=>nodes.map(n=>n.value));
     const expected={finance_reviewer:['finance'],hr_manager:['hr'],catering_manager:['catering'],employee:['general','finance','hr','catering']}[role];
     assert.deepEqual(options,expected);
    }
   }finally{await reviewContext.close()}
  }
  for(const originHeader of ['null','https://totaggroup.com','https://evil.invalid']){
   const r=await context.request.post('https://127.0.0.1:'+port+'/staging/login',{headers:{Origin:originHeader},form:{username:account.username,password}});assert.equal(r.status(),403);
  }
  assert.equal((await context.request.post('https://127.0.0.1:'+port+'/staging/login',{headers:{'X-Forwarded-Host':'totaggroup.com'},form:{}})).status(),403);
 }finally{
  if(browser)await browser.close();if(nginx&&nginx.exitCode===null){nginx.kill('SIGTERM');await new Promise(r=>nginx.once('exit',r))}
  if(server)await new Promise(r=>server.close(r));await rm(dir,{recursive:true,force:true});
 }
});
