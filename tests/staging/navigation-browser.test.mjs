// Actual built corporate website, PostgreSQL16, six generated accounts and Nginx.
// Disposable GitHub runner only. Browser domain is reserved; all traffic is loopback.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,mkdir,rm} from 'node:fs/promises';
import {spawn,spawnSync} from 'node:child_process';
import {randomBytes,randomUUID} from 'node:crypto';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import pg from 'pg';
import {migrate,poolFor} from '../../staging/database.mjs';
import {provision} from '../../staging/admin.mjs';
import {roles} from '../../staging/config.mjs';
import {createApp} from '../../staging/server.mjs';

test('UI001: responsive banner, corporate/subsidiary navigation and six role workspaces',{timeout:240000},async()=>{
 assert.equal(process.env.GITHUB_ACTIONS,'true','Disposable runner required');
 const bootstrap=new URL(process.env.CODEX_UI_BOOTSTRAP_URL);
 assert.equal(bootstrap.hostname,'127.0.0.1');assert.equal(bootstrap.pathname,'/totag_codex_staging');
 const {chromium}=await import(pathToFileURL(process.env.CODEX_PLAYWRIGHT_MODULE));
 const directory=await mkdtemp(path.join(os.tmpdir(),'codex-navigation-'));
 const credentialsFile='/app/run/navigation-'+randomUUID()+'.json';
 const output='test-results/staging-navigation';await mkdir(output,{recursive:true});
 const root=new pg.Pool({connectionString:bootstrap.href});let pool,server,nginx,browser;let logins=0;
 const checks=[];const record=name=>{checks.push(name);console.log('NAVIGATION_CHECK '+name)};
 const secret=()=>randomBytes(48).toString('hex');
 try{
  const dsns={};
  for(const role of ['codex_staging_app','codex_staging_migrator']){
   const password=secret();const {rows:[row]}=await root.query("SELECT format('CREATE ROLE %I LOGIN PASSWORD %L NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS',$1::text,$2::text) AS sql",[role,password]);await root.query(row.sql);
   const dsn=new URL(bootstrap);dsn.username=role;dsn.password=password;dsns[role]=dsn.href;
  }
  await root.query('REVOKE ALL ON DATABASE totag_codex_staging FROM PUBLIC; GRANT CONNECT ON DATABASE totag_codex_staging TO codex_staging_app,codex_staging_migrator; GRANT CREATE ON DATABASE totag_codex_staging TO codex_staging_migrator; REVOKE CREATE ON SCHEMA public FROM PUBLIC; GRANT USAGE,CREATE ON SCHEMA public TO codex_staging_migrator');
  await migrate(dsns.codex_staging_migrator);
  const c={database:dsns.codex_staging_app,secret:secret(),ttl:900};
  await provision(c,credentialsFile,[...roles,'merchandise_sales','merchandise_warehouse']);const accounts=JSON.parse(await readFile(credentialsFile,'utf8')).accounts;assert.equal(accounts.length,8);
  pool=poolFor(c.database);
  const identities=(await pool.query('SELECT id,username,role FROM codex_staging.accounts')).rows;
  const employee=identities.find(a=>a.role==='employee');const submitted={};
  for(const area of ['finance','hr','catering']){const id=randomUUID();submitted[area]=id;await pool.query("INSERT INTO codex_staging.review_tasks(id,owner_id,area,title,status) VALUES($1,$2,$3,$4,'submitted')",[id,employee.id,area,'Synthetic '+area+' review'])}
  await pool.query(`INSERT INTO codex_staging.merchandise_orders
    (id,buyer_id,product_id,product_name,quantity,subtotal,delivery_fee,total,status,receipt_reference)
    SELECT $1,$2,id,name,1,35,2.50,37.50,'awaiting_finance','STG-NAV-FINANCE'
    FROM public.products WHERE sku='STG-MERCH-SCHOOL-ARMCHAIR'`,[randomUUID(),employee.id]);
  const listener=net.createServer();await new Promise(r=>listener.listen(0,'127.0.0.1',r));const port=listener.address().port;await new Promise(r=>listener.close(r));
  const origin='https://codex-navigation.invalid:'+port;
  const app=await createApp({...c,origin},pool);
  server=http.createServer((req,res)=>{if(req.method==='POST'&&req.url==='/staging/login')logins++;app(req,res)});await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const command=(name,args,input)=>{const r=spawnSync(name,args,{input,encoding:'utf8'});assert.equal(r.status,0,name+' fixture setup failed; output withheld');return r.stdout.trim()};
  const gate=secret();const verifier=command('openssl',['passwd','-apr1','-stdin'],gate+'\n');
  await writeFile(directory+'/htpasswd','review:'+verifier+'\n',{mode:0o600});
  command('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-keyout',directory+'/key.pem','-out',directory+'/cert.pem','-days','1','-subj','/CN=codex-navigation.invalid']);
  await writeFile(directory+'/upstream.conf','server 127.0.0.1:'+server.address().port+';\n');
  await writeFile(directory+'/location.conf',await readFile('scripts/codex/nginx/staging-location.conf','utf8'));
  await writeFile(directory+'/nginx.conf',`pid ${directory}/nginx.pid; error_log ${directory}/error.log; events {} http { access_log off; client_body_temp_path ${directory}/body; proxy_temp_path ${directory}/proxy; upstream totag_codex_staging { include ${directory}/upstream.conf; } server { listen 127.0.0.1:${port} ssl; server_name codex-navigation.invalid; ssl_certificate ${directory}/cert.pem; ssl_certificate_key ${directory}/key.pem; auth_basic "Synthetic review"; auth_basic_user_file ${directory}/htpasswd; location / { include ${directory}/location.conf; } } }`);
  command('nginx',['-t','-p',directory+'/','-c',directory+'/nginx.conf']);
  nginx=spawn('nginx',['-p',directory+'/','-c',directory+'/nginx.conf','-g','daemon off;'],{stdio:'ignore'});
  await new Promise((resolve,reject)=>{let n=0;const probe=()=>{const s=net.connect(port,'127.0.0.1',()=>{s.destroy();resolve()});s.on('error',()=>{s.destroy();if(++n>50)reject(Error('Fixture unavailable'));else setTimeout(probe,100)})};probe()});
  browser=await chromium.launch({headless:true,args:['--no-proxy-server','--host-resolver-rules=MAP codex-navigation.invalid 127.0.0.1']});
  const anonymous=await browser.newContext({ignoreHTTPSErrors:true});assert.equal((await anonymous.request.get('https://127.0.0.1:'+port+'/')).status(),401);await anonymous.close();
  const viewports=[{name:'desktop',width:1440,height:900},{name:'tablet',width:820,height:1180},{name:'mobile',width:390,height:844}];
  const subsidiaries=[['TOTAG Cargo Handling','/cargo'],['TOTAG FARM','/farm'],['TOTAG Petroleum Services','/petroleum'],['TOTAG General Construction','/construction'],['TOTAG General Merchandise','/general-merchandise'],['TOTAG IT Services & SaaS','/it-services'],['TOTAG Catering & Event Planning Services (TOCEPS)','/catering'],['TOTAG Stationery Supplies','/stationery'],['TOTAG Solar Smart Power','/solar']];
  const renderErrors=new WeakMap();
  async function hit(locator){
   assert.deepEqual(renderErrors.get(locator.page())||[],[],'Navigation must not encounter an uncaught application render error');
   await locator.scrollIntoViewIfNeeded();
   assert.ok(await locator.isVisible());
   assert.ok(await locator.evaluate(el=>{const b=el.getBoundingClientRect();if(b.left<0||b.top<0||b.right>innerWidth+1||b.bottom>innerHeight+1)return false;return [[.25,.5],[.5,.5],[.75,.5]].every(([x,y])=>{const top=document.elementFromPoint(b.left+b.width*x,b.top+b.height*y);return top===el||el.contains(top)})}),'Navigation control is obstructed or outside viewport');
  }
  async function website(page){
   await page.goto(origin+'/');await page.locator('[data-codex-corporate-header]').waitFor();
   const intro=page.getByRole('button',{name:'Enter Site',exact:true});if(await intro.isVisible()){await intro.click();await intro.waitFor({state:'hidden'})}
   await page.locator('[data-codex-fallback-notice]').waitFor({state:'detached'});
  }
  async function menu(page,viewport){
   if(viewport.width<1280){await hit(page.getByRole('button',{name:'Open corporate menu',exact:true}));await page.getByRole('button',{name:'Open corporate menu',exact:true}).click();return page.locator('#corporate-mobile-menu')}
   return page.getByRole('navigation',{name:'Corporate navigation'});
  }
  for(const [index,role]of roles.entries()){
   const account=accounts.find(a=>a.role===role);
   const context=await browser.newContext({ignoreHTTPSErrors:true,httpCredentials:{username:'review',password:gate},viewport:viewports[0],reducedMotion:'reduce'});
   try{
    const page=await context.newPage();const errors=[];renderErrors.set(page,errors);page.on('pageerror',error=>errors.push(error.message));await page.goto(origin+'/staging/login');await page.locator('[name=username]').fill(account.username);await page.locator('[name=password]').fill(account.password);
    await Promise.all([page.waitForURL(origin+'/staging'),page.getByRole('button',{name:'Sign in',exact:true}).click()]);
    await page.waitForFunction(role=>document.querySelector('#identity').textContent.includes(role),role);
    const permission=await page.evaluate(async({role,submitted})=>{
     const session=await(await fetch('/api/staging/session')).json();
     const request=(path,method='GET',body)=>fetch('/api/staging/'+path,{method,headers:{'X-Codex-Access-Token':session.token,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});
     const area={finance_reviewer:'finance',hr_manager:'hr',catering_manager:'catering'}[role];
     const results={role:session.user.role,audit:(await request('audit')).status,missingJwt:(await fetch('/api/staging/tasks')).status};
     results.create=(await request('tasks','POST',{title:'Synthetic '+role,area:area||'general'})).status;
     if(area){results.approve=(await request('tasks/'+submitted[area]+'/approve','POST')).status;results.foreign=(await request('tasks','POST',{title:'denied',area:area==='finance'?'hr':'finance'})).status}
     results.quarantine=(await fetch('/api/payments/mobile-money',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'})).status;
     return results;
    },{role,submitted});
    assert.equal(permission.role,role);assert.equal(permission.audit,['staging_admin','auditor'].includes(role)?200:403);assert.equal(permission.missingJwt,401);assert.equal(permission.create,role==='auditor'?403:201);assert.equal(permission.quarantine,503);
    if(permission.approve){assert.equal(permission.approve,200);assert.equal(permission.foreign,403)}
    record(role+': cookie/JWT, area/audit permissions and quarantine preserved');
    for(const viewport of role==='staging_admin'?[...viewports,{name:'narrow-mobile',width:320,height:568},{name:'small-desktop',width:1024,height:768}]:viewports){
     await page.setViewportSize(viewport);await website(page);
     const brand=page.getByRole('button',{name:'TOTAG corporate homepage',exact:true});await hit(brand);
     const notice=page.getByRole('note',{name:'Codex staging notice'});assert.equal(await notice.count(),1);
     const brandBox=await brand.boundingBox(),noticeBox=await notice.boundingBox();assert.ok(brandBox.y+brandBox.height<=noticeBox.y+1);
     const navigation=await menu(page,viewport);for(const name of ['Home','About Us','Services','Contact'])await hit(navigation.getByRole('button',{name,exact:true}));
     await navigation.getByRole('button',{name:'Services',exact:true}).click();
     await page.waitForFunction(()=>scrollY>0);await hit(brand);
     await page.evaluate(()=>scrollTo(0,0));
     const navigation2=await menu(page,viewport);
     const [name,href]=subsidiaries[index];
     if(viewport.width>=1280){await hit(navigation2.getByRole('button',{name:'Subsidiaries',exact:true}));await navigation2.getByRole('button',{name:'Subsidiaries',exact:true}).click();await hit(page.getByRole('menuitem').filter({hasText:name}));await page.getByRole('menuitem').filter({hasText:name}).click()}
     else{await hit(navigation2.getByRole('button',{name,exact:true}));await navigation2.getByRole('button',{name,exact:true}).click()}
     await page.waitForFunction(href=>location.pathname===href,href);await hit(brand);
     const portalRoot=viewport.width<1280?await menu(page,viewport):page.locator('[data-codex-corporate-header]');
     const portal=portalRoot.getByRole('button',{name:/review workspace/i});await hit(portal);await portal.click();await page.waitForURL(origin+'/staging');
     await page.waitForFunction(role=>document.querySelector('#identity').textContent.includes(role),role);
     assert.equal(await page.locator('[name=password]').count(),0);
     if(role==='staging_admin'){await website(page);await page.screenshot({path:output+'/'+viewport.name+'.png',fullPage:false})}
     record(role+' '+viewport.name+': banner clear, navigation/subsidiary/portal clickable, session reused');
    }
    if(role==='staging_admin'){
     await page.setViewportSize(viewports[0]);
     for(const [name,href]of subsidiaries){await website(page);const nav=await menu(page,viewports[0]);await nav.getByRole('button',{name:'Subsidiaries',exact:true}).click();const item=page.getByRole('menuitem').filter({hasText:name});await hit(item);if(href==='/catering')await page.screenshot({path:output+'/desktop-dropdown.png'});await item.click();await page.waitForFunction(href=>location.pathname===href,href);await hit(page.getByRole('button',{name:'TOTAG corporate homepage',exact:true}));record('All-subsidiary navigation '+href)}
    }
    if(role==='staging_admin'){
     await website(page);
     assert.equal(await page.locator('video[autoplay]').count(),0);
     await page.route('**/videos/totag-brand-story.mp4',route=>route.abort());
     try{
      await page.getByRole('button',{name:/Replay Opening/i}).click();
      await page.getByRole('button',{name:'Enter Site',exact:true}).waitFor({state:'hidden'});
      await hit(page.getByRole('button',{name:'TOTAG corporate homepage',exact:true}));
     }finally{await page.unroute('**/videos/totag-brand-story.mp4')}
     record('FA01 homepage: optional intro and video failure recovery');
     for(const viewport of viewports){
      await page.setViewportSize(viewport);
      for(const [name,href] of subsidiaries){
       await page.goto(origin+href);
       await hit(page.getByRole('button',{name:'TOTAG corporate homepage',exact:true}));
       await page.screenshot({path:output+'/all-'+href.slice(1)+'-'+viewport.name+'.png'});
       record('FA01 '+href+' '+viewport.name+': public page rendered');
      }
     }
     await page.evaluate(()=>localStorage.setItem('totagAdmin',JSON.stringify({role:'admin',username:'synthetic'})));
     try{
      await page.goto(origin+'/solar');
      await page.getByText('Legacy staff console disabled. Use the authorized review workspace.',{exact:true}).waitFor();
      assert.equal(await page.getByText('Staff Console Active',{exact:false}).count(),0);
      assert.equal(await page.getByRole('button',{name:/Staff Back-Office Login|Access 9 Back-Office Modules/i}).count(),0);
      assert.equal(await page.getByRole('tab',{name:/CRM Leads/i}).count(),0);
      record('FA01 Solar: forged legacy storage does not unlock staff console');
     }finally{await page.evaluate(()=>localStorage.removeItem('totagAdmin'))}
     await page.goto(origin+'/petroleum');
     await page.getByText('Demo data · no live sync',{exact:true}).waitFor();
     assert.equal(await page.getByText('Depot Live Sync Active',{exact:true}).count(),0);
     record('FA01 Petroleum: synthetic telemetry explicitly labeled');
     await page.waitForTimeout(3200);
     assert.equal(await page.getByText('Hello! 👋 How may I assist you today?',{exact:true}).count(),0);
     record('FA01 unsolicited chatbot greeting absent');
     // Verify normal-motion autoplay separately from existing reduced-motion navigation checks.
     await page.emulateMedia({reducedMotion:'no-preference'});
     try{
      for(const href of ['/catering','/solar']){
       await page.goto(origin+href);
       await page.mouse.move(0,0);
       const hero=page.locator('[aria-roledescription="carousel"]').first();
       await hero.getByRole('button',{name:'Pause slideshow',exact:true}).waitFor();
       await page.waitForFunction(()=>{const i=document.querySelector('[aria-roledescription="carousel"] img');return !!i&&i.complete&&i.naturalWidth>0});
       const first=await hero.locator('img').getAttribute('src');
       const started=Date.now();
       await page.waitForFunction(first=>{const i=document.querySelector('[aria-roledescription="carousel"] img');return !!i&&i.getAttribute('src')!==first&&i.complete&&i.naturalWidth>0},first,{timeout:15000});
       assert.ok(Date.now()-started<4800,'loaded photograph should advance within the three-second dwell plus delivery tolerance');
       const outgoing=hero.locator('[data-carousel-outgoing="true"]');
       await outgoing.waitFor({state:'visible'});
       assert.ok((await outgoing.evaluate(el=>getComputedStyle(el).backgroundImage)).includes(first),'outgoing photograph must remain behind the incoming image');
       await page.waitForFunction(()=>{const h=document.querySelector('[aria-roledescription="carousel"]');const i=h?.querySelector('img');return !!i&&Number(getComputedStyle(i).opacity)>=0.99},undefined,{timeout:3000});
       record('FA01 '+href+': cinematic dissolve retains outgoing photograph until incoming image is visible');
       await hero.getByRole('button',{name:'Pause slideshow',exact:true}).click();
       await page.mouse.move(0,0);
       const paused=await hero.locator('img').getAttribute('src');
       await page.waitForTimeout(5500);
       assert.equal(await hero.locator('img').getAttribute('src'),paused);
       await hero.getByRole('button',{name:'Play slideshow',exact:true}).click();
       await page.mouse.move(0,0);
       await page.waitForFunction(paused=>{const i=document.querySelector('[aria-roledescription="carousel"] img');return !!i&&i.getAttribute('src')!==paused&&i.complete&&i.naturalWidth>0},paused,{timeout:15000});
       record('FA01 '+href+': automatic playback, pause and resume under normal motion');
      }
     }finally{await page.emulateMedia({reducedMotion:'reduce'})}
     // Dedicated media checks use the same isolated HTTPS fixture and real built pages.
     for(const viewport of viewports){
      await page.setViewportSize(viewport);
      for(const href of ['/catering','/solar']){
       await page.goto(origin+href);
       const hero=page.locator('[aria-roledescription="carousel"]').first();
       await hero.waitFor();
       const image=hero.locator('img');
       await image.waitFor();
       assert.equal(await hero.locator('[data-carousel-outgoing="true"]').count(),0,'reduced motion must omit the dissolve layer');
       await page.waitForFunction(()=>{const i=document.querySelector('[aria-roledescription="carousel"] img');return !!i&&i.complete&&i.naturalWidth>0});
       const first=await image.getAttribute('src');
       const next=hero.getByRole('button',{name:'Next photo',exact:true});
       await hit(next);await next.click();
       await page.waitForFunction(first=>{const i=document.querySelector('[aria-roledescription="carousel"] img');return !!i&&i.getAttribute('src')!==first&&i.complete&&i.naturalWidth>0},first);
       const previous=hero.getByRole('button',{name:'Previous photo',exact:true});
       await hit(previous);await previous.focus();await page.keyboard.press('Enter');
       await page.waitForFunction(first=>{const i=document.querySelector('[aria-roledescription="carousel"] img');return !!i&&i.getAttribute('src')===first&&i.complete&&i.naturalWidth>0},first);
       assert.equal(await hero.getByRole('button',{name:'Play slideshow'}).count(),0);
       await hero.screenshot({path:output+'/media-'+href.slice(1)+'-'+viewport.name+'.png'});
       record('FA01 '+href+' '+viewport.name+': actual hero image decode, next, keyboard previous, reduced motion');
      }
     }
     await page.route('**/images/catering/**',route=>route.abort());
     try{
      await page.goto(origin+'/catering');
      const hero=page.locator('[aria-roledescription="carousel"]').first();
      await hero.waitFor();
      await page.waitForFunction(()=>{const h=document.querySelector('[aria-roledescription="carousel"]');return !!h&&!h.querySelector('img')&&h.textContent.includes('Photograph unavailable')});
      assert.equal(await hero.getByRole('button',{name:'Next photo',exact:true}).count(),0);
      record('FA01 Catering: all image requests fail safely without misleading caption');
     }finally{await page.unroute('**/images/catering/**')}
     for(const viewport of viewports){
      await page.setViewportSize(viewport);
      for(const [href,file] of [['/petroleum','fuel-storage.jpg'],['/it-services','server-racks.jpg'],['/general-merchandise','warehouse-goods.jpg']]){
       await page.goto(origin+href);
       const hero=page.locator('[aria-roledescription="carousel"]').first();
       await hero.waitFor();
       await page.waitForFunction(file=>{const h=document.querySelector('[aria-roledescription="carousel"]');const i=h?.querySelector('img');return !!i&&i.getAttribute('src')==='/images/fa01/'+file&&i.complete&&i.naturalWidth>0&&h.textContent.includes('third-party photograph')},file);
       await hero.screenshot({path:output+'/media-'+href.slice(1)+'-'+viewport.name+'.png'});
       record('FA01 '+href+' '+viewport.name+': approved local image decoded and illustrative caption visible');
      }
     }
     await page.route('**/images/fa01/**',route=>route.abort());
     try{
      for(const href of ['/petroleum','/it-services','/general-merchandise']){
       await page.goto(origin+href);
       await page.waitForFunction(()=>{const h=document.querySelector('[aria-roledescription="carousel"]');return !!h&&!h.querySelector('img')&&h.textContent.includes('Photograph unavailable')&&!h.textContent.includes('third-party photograph')});
       record('FA01 '+href+': failed local image falls back safely');
      }
     }finally{await page.unroute('**/images/fa01/**')}
     const retry=page.getByRole('button',{name:'Retry photographs',exact:true});
     await retry.click();
     await page.waitForFunction(()=>{const h=document.querySelector('[aria-roledescription="carousel"]');const i=h?.querySelector('img');return !!i&&i.complete&&i.naturalWidth>0&&h.textContent.includes('third-party photograph')});
     record('FA01 Merchandise: retry after interrupted asset delivery restores photograph');
     for(const [href,file] of [['/it-services','server-racks.jpg'],['/petroleum','fuel-storage.jpg']]){
      const pattern='**/images/fa01/'+file;
      await page.route(pattern,route=>route.abort());
      try{
       await page.goto(origin+href);
       await page.getByRole('button',{name:'Retry photographs',exact:true}).waitFor();
      }finally{await page.unroute(pattern)}
      await page.getByRole('button',{name:'Retry photographs',exact:true}).click();
      await page.waitForFunction(file=>{const h=document.querySelector('[aria-roledescription="carousel"]');const i=h?.querySelector('img');return !!i&&i.getAttribute('src')==='/images/fa01/'+file&&i.complete&&i.naturalWidth>0&&h.textContent.includes('third-party photograph')},file);
      record('FA01 '+href+': retry after interrupted delivery restores photograph');
     }
     await page.goto(origin+'/farm');
     await page.getByText('Demonstration Seed-to-Shelf Batch Lookup',{exact:true}).waitFor();
     await page.getByPlaceholder('Enter Batch ID (e.g. BATCH-2026-RICE-091)').fill('BATCH-2026-RICE-091');
     await page.getByRole('button',{name:'Look up sample lot',exact:true}).click();
     await page.getByText('DEMONSTRATION COMMODITY BATCH',{exact:true}).waitFor();
     assert.ok(await page.getByRole('button',{name:'Certificate unavailable'}).isDisabled());
     record('FA01 FARM: sample provenance explicitly identified; unsupported certificate download disabled');



    }
    const merchandiseHeading = {
     staging_admin:'Merchandise Administration',
     finance_reviewer:'Merchandise Finance',
     employee:'Merchandise Buyer',
    }[role];
    if (merchandiseHeading) {
     await page.goto(origin+'/staging');
     await page.getByRole('link',{name:'Merchandise test orders',exact:true}).click();
     await page.waitForURL(origin+'/general-merchandise?review=orders');
     await page.getByRole('heading',{name:merchandiseHeading,exact:true}).waitFor();
     assert.equal(await page.getByRole('link',{name:'Back to website'}).getAttribute('href'),'/');
     assert.ok(await page.getByRole('button',{name:'Sign out',exact:true}).isVisible());
     if (role === 'staging_admin') {
      await page.getByRole('heading',{name:'Order overview'}).waitFor();
      assert.equal(await page.getByRole('button',{name:'Verify test receipt'}).count(),0);
      for (const legacy of ['/merchandise-account','/merchant-login','/#/order-tracking']) {
       await page.goto(origin+legacy);
       await page.waitForURL(origin+'/general-merchandise?review=orders');
       await page.getByRole('heading',{name:merchandiseHeading,exact:true}).waitFor();
      }
     } else if (role === 'finance_reviewer') {
      await page.getByRole('heading',{name:'Receipts awaiting verification'}).waitFor();
      await page.getByLabel('Test receipt reference').fill('STG-NAV-FINANCE');
      await page.getByLabel('Test receipt amount (USD)').fill('37.50');
      await page.getByRole('button',{name:'Verify test receipt'}).click();
      await page.getByText('No receipts are awaiting verification.',{exact:true}).waitFor();
      await page.getByRole('button',{name:'View processed orders'}).click();
      await page.getByText('Submitted test reference STG-NAV-FINANCE',{exact:true}).waitFor();
     } else {
      await page.getByRole('link',{name:'Storefront',exact:true}).click();
      await page.getByRole('searchbox',{name:'Search catalog'}).fill('benches');
      await page.getByRole('button',{name:'View School benches',exact:true}).click();
      const dialog=page.getByRole('dialog',{name:'School benches'});
      await dialog.getByRole('button',{name:'Request a test quote'}).click();
      await dialog.getByLabel('Project requirements').fill('20 benches for a staging classroom');
      await dialog.getByRole('button',{name:'Submit test quote request'}).click();
      await dialog.getByText(/Test quote request submitted/).waitFor();
      await dialog.getByRole('button',{name:'Close',exact:true}).click();
      await page.getByRole('searchbox',{name:'Search catalog'}).fill('');
      assert.ok(await page.evaluate(async () => {
       const image=new Image();
       image.src='/images/merchandise/offers.webp';
       await image.decode();
       return image.naturalWidth===1536;
      }));
      await page.getByRole('button',{name:'View Locally made school armchair',exact:true}).click();
      await page.getByRole('link',{name:'Open test checkout',exact:true}).click();
      await page.getByLabel('Product').selectOption({label:'Locally made school armchair · US$35.00'});
      await page.getByRole('button',{name:'Place test order',exact:true}).click();
      await page.getByText('Locally made school armchair × 1 · USD 37.50',{exact:true}).waitFor();
      await page.getByLabel('Test receipt reference').last().fill('STG-NAV-ARMCHAIR');
      await page.getByRole('button',{name:'Submit test receipt',exact:true}).click();
      await page.getByText('Submitted test reference STG-NAV-ARMCHAIR',{exact:true}).waitFor();
     }
     record(role+': role-specific Merchandise workspace and storefront');
    }
    await page.goto(origin+'/#/admin-login');await page.waitForURL(origin+'/staging');
    await page.goto(origin+'/farm/login');await page.waitForURL(origin+'/staging');
    record(role+': native and SPA legacy sign-in links reuse review session');
    assert.deepEqual(errors,[],'All corporate and subsidiary pages must render without uncaught JavaScript errors');
   }finally{await context.close()}
  }
  assert.equal(logins,6,'Navigation must not require duplicate application authentication');
  const rfqContexts=[];
  try {
   async function openQuotes(role){
    const context=await browser.newContext({ignoreHTTPSErrors:true,httpCredentials:{username:'review',password:gate},viewport:viewports[0]});
    rfqContexts.push(context);
    const page=await context.newPage(), account=accounts.find(a=>a.role===role);
    await page.goto(origin+'/staging/login');
    await page.locator('[name=username]').fill(account.username);
    await page.locator('[name=password]').fill(account.password);
    await Promise.all([page.waitForURL(origin+'/staging'),page.getByRole('button',{name:'Sign in',exact:true}).click()]);
    await page.getByRole('link',{name:'Merchandise quote requests',exact:true}).click();
    return page;
   }
   const sales=await openQuotes('merchandise_sales'), buyer=await openQuotes('employee');
   await sales.getByRole('heading',{name:'Merchandise Sales Inbox'}).waitFor();
   await buyer.getByRole('heading',{name:'My Quote Requests'}).waitFor();
   const bench=page=>page.getByRole('button',{name:/School benches/});
   await bench(sales).click();
   await sales.getByRole('button',{name:'Claim request'}).click();
   await sales.getByLabel('Reply',{exact:true}).fill('What delivery date and bench dimensions work?');
   await sales.getByRole('button',{name:'Send reply'}).click();
   await sales.getByText('What delivery date and bench dimensions work?',{exact:true}).waitFor();
   await bench(buyer).click();
   await buyer.getByText('What delivery date and bench dimensions work?',{exact:true}).waitFor();
   await buyer.getByLabel('Reply',{exact:true}).fill('January delivery, standard classroom size.');
   await buyer.getByRole('button',{name:'Send reply'}).click();
   await buyer.getByText('January delivery, standard classroom size.',{exact:true}).waitFor();
   await sales.reload();
   await bench(sales).click();
   await sales.getByText('January delivery, standard classroom size.',{exact:true}).waitFor();
   await sales.getByRole('button',{name:'Draft quotation'}).click();
   await sales.getByLabel('Description',{exact:true}).fill('School bench');
   await sales.getByLabel('Quantity',{exact:true}).fill('20');
   await sales.getByLabel('Unit price (USD)',{exact:true}).fill('50');
   await sales.getByLabel('Scope',{exact:true}).fill('20 benches for one classroom');
   await sales.getByLabel('Delivery or implementation',{exact:true}).fill('January delivery');
   await sales.getByLabel('Payment terms',{exact:true}).fill('Due before dispatch');
   await sales.getByLabel('Expiry date (UTC)',{exact:true}).fill(new Date(Date.now()+86400000*14).toISOString().slice(0,10));
   await sales.getByRole('button',{name:'Issue quote'}).click();
   await sales.getByRole('button',{name:'Draft revision'}).click();
   await sales.getByLabel('Unit price (USD)',{exact:true}).fill('48');
   await sales.getByRole('button',{name:'Issue quote'}).click();
   await sales.getByText(/Quote v2/).waitFor();
   await buyer.reload();
   await bench(buyer).click();
   const {rows:[rfq]}=await pool.query("SELECT id FROM codex_staging.merchandise_rfqs WHERE offer='School benches'");
   const finance=await openQuotes('finance_reviewer');
   const rfqUrl='/api/merchandise/review/quotes/'+rfq.id;
   assert.equal(await finance.evaluate(async url=>(await fetch(url)).status,rfqUrl),404);
   assert.equal(await buyer.evaluate(async url=>(await fetch(url+'/accept',{
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({version:1})
   })).status,rfqUrl),409);
   await buyer.getByRole('button',{name:'Accept quote v2',exact:true}).click();
   await buyer.getByText(/Quote v2 accepted. Order handoff reference/).waitFor();
   assert.equal(await buyer.getByRole('button',{name:'Accept quote v1',exact:true}).count(),0);
   await finance.reload();
   await bench(finance).click();
   await finance.getByText(/Quote v2 accepted. Order handoff reference/).waitFor();
   assert.equal(await finance.getByText('January delivery, standard classroom size.',{exact:true}).count(),0);
   const warehouse=await openQuotes('merchandise_warehouse');
   assert.equal(await warehouse.evaluate(async url=>(await fetch(url)).status,rfqUrl),404);
   await buyer.getByLabel('Quote receipt reference',{exact:true}).fill('RFQ-NAV-BENCH');
   await buyer.getByLabel('Quote receipt amount (USD)',{exact:true}).fill('950.00');
   await buyer.getByRole('button',{name:'Submit quote receipt'}).click();
   await buyer.getByRole('region',{name:'Payment and fulfillment'}).getByText('Awaiting Finance',{exact:true}).waitFor();
   await finance.reload();
   await bench(finance).click();
   await finance.getByLabel('Quote receipt reference',{exact:true}).fill('RFQ-NAV-BENCH');
   await finance.getByLabel('Quote receipt amount (USD)',{exact:true}).fill('950.00');
   await finance.getByRole('button',{name:'Verify quote receipt'}).click();
   await finance.getByRole('alert').filter({hasText:'must match'}).waitFor();
   await finance.getByRole('button',{name:'Request receipt correction'}).click();
   await finance.getByLabel('Reason for correction').fill('The accepted amount is 960.00.');
   await finance.getByRole('button',{name:'Send correction request'}).click();
   await finance.getByRole('region',{name:'Payment and fulfillment'}).getByText('Receipt needs correction',{exact:true}).waitFor();
   await buyer.reload();
   await bench(buyer).click();
   await buyer.getByLabel('Quote receipt reference',{exact:true}).fill('RFQ-NAV-BENCH');
   await buyer.getByLabel('Quote receipt amount (USD)',{exact:true}).fill('960.00');
   await buyer.getByRole('button',{name:'Submit quote receipt'}).click();
   await buyer.getByRole('region',{name:'Payment and fulfillment'}).getByText('Awaiting Finance',{exact:true}).waitFor();
   await finance.reload();
   await bench(finance).click();
   await finance.getByLabel('Quote receipt reference',{exact:true}).fill('RFQ-NAV-BENCH');
   await finance.getByLabel('Quote receipt amount (USD)',{exact:true}).fill('960.00');
   await finance.getByRole('button',{name:'Verify quote receipt'}).click();
   await finance.getByRole('region',{name:'Payment and fulfillment'}).getByText('Ready to pack',{exact:true}).waitFor();
   await warehouse.reload();
   await bench(warehouse).click();
   assert.equal(await warehouse.getByText(/Test receipt RFQ-NAV-BENCH/).count(),0);
   await warehouse.getByRole('button',{name:'Mark packed'}).click();
   await warehouse.getByRole('region',{name:'Payment and fulfillment'}).getByText('Ready to dispatch',{exact:true}).waitFor();
   record('Merchandise quoted goods: receipt mismatch, correction, Finance verification and warehouse routing');
   record('Merchandise RFQ: buyer submits, Sales claims, both reply, Sales revises and buyer accepts an order handoff');
  } finally {
   await Promise.all(rfqContexts.map(context=>context.close()));
  }

  const evidence={source:process.env.CODEX_SOURCE_SHA,passed:checks.length,checks,roles,viewports,applicationLogins:logins,scope:'Built website on loopback HTTPS through real Nginx Basic, six generated PostgreSQL16 review accounts; no live hosts or credentials'};
  await writeFile(output+'/evidence.json',JSON.stringify(evidence,null,2)+'\n');console.log('STAGING_NAVIGATION_EVIDENCE '+JSON.stringify(evidence));
 }finally{
  if(browser)await browser.close();if(nginx&&nginx.exitCode===null){nginx.kill('SIGTERM');await new Promise(r=>nginx.once('exit',r))}
  if(server){server.closeAllConnections();await new Promise(r=>server.close(r))}if(pool)await pool.end();await root.end();await rm(credentialsFile,{force:true});await rm(directory,{recursive:true,force:true});
 }
});
