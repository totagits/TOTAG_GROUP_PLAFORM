import {readFile,readlink} from 'node:fs/promises';
import {setTimeout as delay} from 'node:timers/promises';

export async function checkIsolation({file='/app/isolation/permit.json',namespaceFile='/proc/self/ns/net',bootFile='/proc/sys/kernel/random/boot_id'}={}) {
  const [raw,namespace,boot]=await Promise.all([readFile(file,'utf8'),readlink(namespaceFile),readFile(bootFile,'utf8')]);
  const permit=JSON.parse(raw);
  if(permit.version!==1 || permit.namespace!==namespace || permit.bootId!==boot.trim() || !/^\d{1,3}(\.\d{1,3}){3}$/.test(permit.databaseAddress||'') || permit.policy!=='database-only') throw new Error('Staging isolation permit invalid');
  return permit;
}

export async function waitForIsolation() {
  const seconds=Number(process.env.STAGING_ISOLATION_WAIT_SECONDS ?? '120');
  if(!Number.isInteger(seconds)||seconds<0||seconds>120)throw new Error('Invalid staging isolation wait');
  const deadline=Date.now()+seconds*1000;
  do {try{return await checkIsolation()}catch{}if(Date.now()>=deadline)break;await delay(500)}while(true);
  throw new Error('Staging isolation not established; listener remains closed');
}
