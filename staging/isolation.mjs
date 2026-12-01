import {readFile,readlink,open} from 'node:fs/promises';
import {constants} from 'node:fs';
import {createHash} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';

export async function checkIsolation({file='/app/isolation/permit.json',namespaceFile='/proc/self/ns/net',bootFile='/proc/sys/kernel/random/boot_id'}={}) {
  const fail=code=>{throw Object.assign(new Error('Staging isolation permit rejected'),{code})};
  const handle=await open(file,constants.O_RDONLY|(constants.O_NOFOLLOW||0));
  try{
    const stat=await handle.stat();
    if(!stat.isFile()||stat.uid!==0||(stat.mode&0o022))fail('PERMIT_UNSAFE_FILE');
    const [raw,namespace,boot]=await Promise.all([handle.readFile('utf8'),readlink(namespaceFile),readFile(bootFile,'utf8')]);
    let permit;try{permit=JSON.parse(raw)}catch{fail('PERMIT_INVALID')}
    if(permit.version!==1||permit.namespace!==namespace||permit.bootId!==boot.trim()||!/^\d{1,3}(\.\d{1,3}){3}$/.test(permit.databaseAddress||'')||permit.policy!=='database-only'||!/^([a-f0-9]{64})$/.test(permit.containerId||''))fail('PERMIT_IDENTITY_MISMATCH');
    const generation=createHash('sha256').update(permit.containerId+namespace+boot.trim()).digest('hex');
    if(permit.generation!==generation)fail('PERMIT_IDENTITY_MISMATCH');
    return permit;
  }finally{await handle.close()}
}

export async function waitForIsolation() {
  const seconds=Number(process.env.STAGING_ISOLATION_WAIT_SECONDS ?? '120');
  if(!Number.isInteger(seconds)||seconds<0||seconds>120)throw new Error('Invalid staging isolation wait');
  const deadline=Date.now()+seconds*1000;
  let code='PERMIT_INVALID';
  do {try{return await checkIsolation()}catch(e){code=e.code==='EACCES'?'PERMIT_NOT_READABLE':e.code==='ENOENT'?'PERMIT_MISSING':/^PERMIT_/.test(e.code||'')?e.code:'PERMIT_INVALID'}if(Date.now()>=deadline)break;await delay(500)}while(true);
  throw Object.assign(new Error('Staging isolation not established; listener remains closed'),{code});
}
