import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,access} from 'node:fs/promises';
const read = p => readFile(p,'utf8');
test('FA01: removed misleading hero assignments and obsolete carousel code',async()=>{
 for(const [page,wrong] of [['petroleum','pylontech-us5000-battery.png'],['it-services','farm-surveyor-field.jpg'],['general-merchandise','farm-rice-harvest.jpg']]){
  const s=await read('client/src/pages/'+page+'.tsx');
  assert.ok(!s.includes(wrong),page);
 }
 const carousel=await read('client/src/components/subsidiary-hero-carousel.tsx');
 assert.equal((carousel.match(/const currentSlide =/g)||[]).length,1);
 assert.ok(!carousel.includes('clearInterval(interval)'));
 assert.ok(carousel.includes('stat.verified === true'));
});
test('FA01: corrected Solar gallery references exist in public and built assets',async()=>{
 const s=await read('client/src/pages/solar.tsx');
 for(const file of ['solar_worker_green_roof.jpg','solar_worker_blue_roof.jpg','solar_workers_blue_roof_angle2.jpg']) assert.ok(!s.includes(file));
 for(const file of ['solar_engineer_deye_inverter.jpg','solar_deye_inverter_room.jpg','solar_roof_installation_green.jpg','solar_roof_installation_blue.jpg','solar_techs_mounting_panels.jpg']){
  for(const dir of ['client/public','dist/public']){
   const bytes=await readFile(dir+'/images/solar/'+file);
   assert.equal(bytes[0],255);assert.equal(bytes[1],216);
  }
 }
 for(const file of ['ballroom_luxury','gala_canopy','navy_banquet','gold_hall','buffet_setting']){
  await access('dist/public/images/catering/catering_'+file+'.jpg');
 }
});
test('FA01: no unrelated Solar photograph in Cargo or Construction',async()=>{
 for(const page of ['cargo','construction']) assert.ok(!(await read('client/src/pages/'+page+'.tsx')).includes('/images/hero/solar-rooftop-team.jpg'));
 assert.ok((await read('client/src/pages/cargo.tsx')).includes('No evidence was attached.'));
});

import {createHash} from 'node:crypto';
test('FA01: installed illustrative photos match approved original checksums in source and build',async()=>{
 const expected=[['petroleum','fuel-storage.jpg','229ed96c6354427bbcc2cf439349be71bc6535a3042ac20228b2eb94a31c0674'],['it-services','server-racks.jpg','5555cef940402c6e2f7e61236af44c620acb7a906febdf67a613ad178b33ed0e'],['general-merchandise','warehouse-goods.jpg','520e9b9ddb6ed2c4d6e9d86712c647116e25108ec40d44d6163875fd0d5f3150']];
 for(const [page,file,sha] of expected){
  const source=await read('client/src/pages/'+page+'.tsx');
  assert.ok(source.includes('/images/fa01/'+file));assert.ok(source.includes('third-party photograph'));
  for(const dir of ['client/public','dist/public']){
   const bytes=await readFile(dir+'/images/fa01/'+file);
   assert.equal(createHash('sha256').update(bytes).digest('hex'),sha,file+' '+dir);
   assert.equal(bytes[0],255);assert.equal(bytes[1],216);
  }
 }
});
