import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,writeFileSync,rmSync,readFileSync} from 'node:fs';
import {randomBytes} from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import bcrypt from 'bcrypt';

const root=path.resolve(import.meta.dirname,'../..');
const file=path.join(root,'docker-compose.codex-staging.yml');
const uuid='jdgcokfvxgxdzfowwwelspet';
const values={NODE_ENV:'production',APP_ENV:'codex-staging',PORT:'3000',HOST:'0.0.0.0',
 PUBLIC_BASE_URL:'https://totag-codex-staging.totaggroup.com',ACCESS_TOKEN_TTL_SECONDS:'900',
 DATABASE_URL:'postgresql://codex_staging_app:'+randomBytes(32).toString('hex')+'@siseonjcvhosevcj6zn89gze:5432/totag_codex_staging',
 JWT_SECRET:randomBytes(48).toString('hex'),STAGING_DATABASE_HOST:'siseonjcvhosevcj6zn89gze',STAGING_MIGRATION_MODE:'verify',
 CODEX_STAGING_BASIC_AUTH_USERS:'review:'+bcrypt.hashSync(randomBytes(32).toString('hex'),10)};

function render(overrides={},omit=[]){
 const directory=mkdtempSync(path.join(os.tmpdir(),'codex-compose-config-'));
 try{
  const env={...process.env};for(const key of Object.keys(values))delete env[key];
  const data={...values,...overrides};for(const key of omit)delete data[key];
  const envFile=path.join(directory,'synthetic.env');
  writeFileSync(envFile,Object.entries(data).map(([k,v])=>k+"='"+v+"'").join('\n')+'\n',{mode:0o600});
  const r=spawnSync('docker',['compose','--env-file',envFile,'-f',file,'config','--format','json'],{cwd:root,env,encoding:'utf8',timeout:30000});
  if(r.error)throw new Error('Docker Compose CLI required for configuration tests');
  return {status:r.status,data:r.status===0?JSON.parse(r.stdout):undefined};
 }finally{rmSync(directory,{recursive:true,force:true})}
}

test('actual Compose parser preserves restricted app, exact readonly bind and existing networks',()=>{
 const r=render();assert.equal(r.status,0,'Compose configuration rejected; values intentionally withheld');
 assert.equal(r.data.name,uuid);assert.deepEqual(Object.keys(r.data.services),['codex-app']);
 const s=r.data.services['codex-app'];assert.equal(s.build.dockerfile,'Dockerfile');assert.equal(s.build.target,'runner');
 assert.equal(s.user,'node');assert.ok(!s.ports?.length);assert.ok(!s.privileged);assert.ok(!s.container_name);
 assert.deepEqual(s.expose.map(String),['3000']);assert.equal(s.environment.DATABASE_URL,values.DATABASE_URL);
 assert.equal(s.environment.JWT_SECRET,values.JWT_SECRET);assert.equal(s.environment.STAGING_MIGRATION_MODE,'verify');
 assert.ok(!('CODEX_STAGING_BASIC_AUTH_USERS' in s.environment));assert.ok(!('MIGRATION_DATABASE_URL' in s.environment));
 assert.equal(s.volumes.length,1);assert.equal(s.volumes[0].type,'bind');
 assert.equal(s.volumes[0].source,'/opt/totag-codex-staging/isolation');assert.equal(s.volumes[0].target,'/app/isolation');
 assert.equal(s.volumes[0].read_only,true);
 // Compose v2 omits false defaults from JSON; v5 emits them explicitly.
 assert.notEqual(s.volumes[0].bind?.create_host_path,true);
 assert.match(readFileSync(file,'utf8'),/create_host_path:\s*false/);
 assert.equal(r.data.networks['codex-data'].external,true);assert.equal(r.data.networks['codex-data'].name,'totag-codex-staging-data');
 assert.equal(r.data.networks['coolify-proxy'].external,true);assert.equal(r.data.networks['coolify-proxy'].name,'coolify');
 assert.equal(s.labels['totag.codex.application'],uuid);assert.equal(s.labels['coolify.applicationUuid'],uuid);assert.ok(!s.build.args || Object.keys(s.build.args).length===0);
 assert.equal(s.healthcheck.test.at(-1),'http://127.0.0.1:3000/health/ready');assert.equal(s.healthcheck.start_period,'2m0s');
});

test('existing bcrypt entry survives dollar signs without embedding plaintext or weakening HTTPS',()=>{
 const r=render();assert.equal(r.status,0);const labels=r.data.services['codex-app'].labels;
 const prefix='traefik.http.';
 // Config serialization escapes dollars for re-parsing; runtime equality is tested separately.
 assert.equal(labels[prefix+'middlewares.codex-'+uuid+'-basic.basicauth.users'].replaceAll('$$','$'),values.CODEX_STAGING_BASIC_AUTH_USERS);
 assert.equal(labels[prefix+'routers.https-0-'+uuid+'.middlewares'],'codex-'+uuid+'-basic');
 assert.equal(labels[prefix+'routers.https-0-'+uuid+'.tls'],'true');
 assert.equal(labels[prefix+'routers.https-0-'+uuid+'.tls.certresolver'],'letsencrypt');
 assert.equal(labels[prefix+'services.codex-'+uuid+'.loadbalancer.server.port'],'3000');
 assert.equal(labels[prefix+'routers.http-0-'+uuid+'.middlewares'],'codex-'+uuid+'-https');
 assert.equal(labels[prefix+'middlewares.codex-'+uuid+'-https.redirectscheme.scheme'],'https');
 assert.equal(labels['traefik.docker.network'],'coolify');
 const source=readFileSync(file,'utf8');assert.match(source,/labels:\s*\n\s*-/,'Coolify4.7.10 Raw parser requires list-form labels');assert.ok(!source.includes(values.JWT_SECRET));assert.ok(!source.includes(values.CODEX_STAGING_BASIC_AUTH_USERS));
});
for(const key of ['DATABASE_URL','JWT_SECRET','CODEX_STAGING_BASIC_AUTH_USERS','APP_ENV'])
 test('Compose fails closed when '+key+' is missing',()=>assert.notEqual(render({},[key]).status,0));
