import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,readlink,writeFile,rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {checkIsolation} from '../../staging/isolation.mjs';
import {createHash} from 'node:crypto';

test('network permit binds to the actual namespace and boot; stale or missing permits fail closed',async()=>{
 const dir=await mkdtemp(path.join(os.tmpdir(),'codex-isolation-'));
 const file=path.join(dir,'permit.json');
 try {
  await assert.rejects(()=>checkIsolation({file}));
  // Linux container test uses real namespace/boot; other hosts test invalid permits.
  if(process.platform!=='linux')return;
  if(process.getuid()!==0){await writeFile(file,'{}');await assert.rejects(()=>checkIsolation({file}),e=>e.code==='PERMIT_UNSAFE_FILE');return}
  const permit={version:1,namespace:await readlink('/proc/self/ns/net'),bootId:(await readFile('/proc/sys/kernel/random/boot_id','utf8')).trim(),databaseAddress:'172.20.0.2',policy:'database-only',containerId:'a'.repeat(64)};
  permit.generation=createHash('sha256').update(permit.containerId+permit.namespace+permit.bootId).digest('hex');
  await writeFile(file,JSON.stringify(permit));assert.equal((await checkIsolation({file})).policy,'database-only');
  for(const field of ['namespace','bootId','policy','version','databaseAddress']){
   await writeFile(file,JSON.stringify({...permit,[field]:'invalid'}));await assert.rejects(()=>checkIsolation({file}));
  }
 } finally {await rm(dir,{recursive:true,force:true})}
});
