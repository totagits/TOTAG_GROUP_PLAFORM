import{config,roles}from'./config.mjs';
import{migrate,poolFor,ready}from'./database.mjs';
import{randomBytes,randomUUID}from'node:crypto';
import bcrypt from'bcrypt';
import{open,unlink}from'node:fs/promises';
export async function accountStatus(c){
 const pool=poolFor(c.database);
 try{await ready(pool);const {rows}=await pool.query('SELECT username,role,active FROM codex_staging.accounts WHERE username=ANY($1::text[]) ORDER BY username',[roles.map(r=>'review_'+r)]);
  return {accounts:roles.map(role=>{const a=rows.find(a=>a.username==='review_'+role);return {username:'review_'+role,expectedRole:role,present:!!a,active:a?.active===true,roleMatches:a?.role===role}}),missing:roles.filter(role=>!rows.some(a=>a.username==='review_'+role)).length};
 }finally{await pool.end()}
}
export async function provision(c,output,requestedRoles=roles){
 if(!output||!output.startsWith('/app/run/')||output.slice(9).includes('/')||output.includes('..'))throw new Error('Private output must be directly beneath /app/run/');
 const file=await open(output,'wx',0o600);const pool=poolFor(c.database);let client,committed=false;
 try{
  await ready(pool);client=await pool.connect();await client.query('BEGIN');await client.query('SELECT pg_advisory_xact_lock(746182342)');
  const accounts=[];
  for(const role of requestedRoles){
   const username='review_'+role;if((await client.query('SELECT 1 FROM codex_staging.accounts WHERE username=$1',[username])).rowCount)continue;
   const password=randomBytes(32).toString('base64url');
   await client.query('INSERT INTO codex_staging.accounts(id,username,password_hash,role) VALUES($1,$2,$3,$4)',[randomUUID(),username,await bcrypt.hash(password,12),role]);
   accounts.push({username,password,role});
  }
  await file.writeFile(JSON.stringify({warning:'Synthetic staging credentials. Transfer privately then delete this file.',accounts},null,2));await file.sync();await client.query('COMMIT');committed=true;return{created:accounts.length,output};
 }finally{if(client){if(!committed)await client.query('ROLLBACK');client.release()}await pool.end();await file.close();if(!committed)await unlink(output).catch(()=>{})}
}
if(process.argv[1]&&new URL(import.meta.url).pathname===process.argv[1]){
 try{const c=config();let result;
  if(process.argv[2]==='migrate'){if(!c.migrationDatabase)throw new Error('MIGRATION_DATABASE_URL required');result=await migrate(c.migrationDatabase)}
  else if(process.argv[2]==='provision')result=await provision(c,process.argv[3]);
  else if(process.argv[2]==='provision-merchandise')result=await provision(c,process.argv[3],['merchandise_warehouse','merchandise_delivery']);
  else if(process.argv[2]==='provision-merchandise-sales')result=await provision(c,process.argv[3],['merchandise_sales']);
  else if(process.argv[2]==='provision-merchandise-implementation')result=await provision(c,process.argv[3],['merchandise_implementation']);
  else if(process.argv[2]==='accounts-status')result=await accountStatus(c);
  else throw new Error('Expected migrate, accounts-status, provision, provision-merchandise provision-merchandise-sales or provision-merchandise-implementation /app/run/private-file.json');
  console.log(JSON.stringify({event:'staging_admin_success',...result}));
 }catch(e){console.error(JSON.stringify({event:'staging_admin_failed',reason:/^(Invalid staging configuration:|MIGRATION_DATABASE_URL required|Expected |Private output)/.test(e.message)?e.message:'Migration or provisioning failed; no credentials logged',sqlstate:/^[A-Z0-9]{5}$/.test(e.code||'')?e.code:undefined}));process.exit(1)}
}
