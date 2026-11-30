import pg from 'pg';
import{createHash}from'node:crypto';
import{readdir,readFile}from'node:fs/promises';
import{fileURLToPath}from'node:url';
export const migrationsDirectory=fileURLToPath(new URL('./migrations/',import.meta.url));
export const poolFor=connectionString=>{
 const pool=new pg.Pool({connectionString,max:5,connectionTimeoutMillis:4000,query_timeout:4000,idleTimeoutMillis:10000});
 // PostgreSQL shutdown emits errors on idle clients; readiness reports503 while liveness survives.
 pool.on('error',()=>console.error(JSON.stringify({event:'staging_database_connection_lost'})));
 return pool;
};
export async function files(directory=migrationsDirectory){return Promise.all((await readdir(directory)).filter(n=>/^\d{4}_[a-z_]+\.sql$/.test(n)).sort().map(async name=>{const sql=await readFile(directory+'/'+name,'utf8');return{name,sql,checksum:createHash('sha256').update(sql).digest('hex')}}))}
export async function identity(client,expectedRole){
 const{rows:[r]}=await client.query("SELECT current_database() AS db,current_user AS username,current_setting('server_version_num')::int AS version,rolsuper,rolcreatedb,rolcreaterole,rolbypassrls FROM pg_roles WHERE rolname=current_user");
 if(r.db!=='totag_codex_staging'||r.username!==expectedRole||r.version<160000||r.version>=170000||r.rolsuper||r.rolcreatedb||r.rolcreaterole||r.rolbypassrls)throw new Error('Database identity or role isolation failed');
}
export async function ready(pool,directory){
 await identity(pool,'codex_staging_app');const expected=await files(directory);
 const{rows}=await pool.query('SELECT name,checksum FROM codex_staging.schema_migrations ORDER BY name');
 if(!expected.length||rows.length!==expected.length||rows.some((r,i)=>r.name!==expected[i].name||r.checksum!==expected[i].checksum))throw new Error('Migration state mismatch');
 const{rows:[r]}=await pool.query("SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE'");
 if(r.n!==83)throw new Error('Incomplete enterprise schema');
 await pool.query('SELECT id FROM codex_staging.accounts LIMIT 0');
}
export async function migrate(connectionString,directory){
 const pool=poolFor(connectionString);let client;let transaction=false;
 try{
  client=await pool.connect();await identity(client,'codex_staging_migrator');await client.query("SET lock_timeout='15s'");
  const{rows:[lock]}=await client.query('SELECT pg_try_advisory_lock(746182341) AS acquired');if(!lock.acquired)throw new Error('Another migration is running');
  const migrations=await files(directory);if(!migrations.length)throw new Error('No migrations available');
  await client.query('BEGIN');transaction=true;
  const{rows:[existing]}=await client.query("SELECT to_regclass('codex_staging.schema_migrations') AS journal");
  if(!existing.journal){
   const{rows:[contents]}=await client.query("SELECT count(*)::int AS n FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname NOT LIKE 'pg_%' AND n.nspname<>'information_schema' AND c.relkind IN ('r','p','v','m','S','f')");
   if(contents.n)throw new Error('Refusing unjournaled nonempty database');
   await client.query('CREATE SCHEMA codex_staging; CREATE TABLE codex_staging.schema_migrations(name text PRIMARY KEY,checksum text NOT NULL,applied_at timestamptz NOT NULL DEFAULT now())');
  }
  const{rows:applied}=await client.query('SELECT name,checksum FROM codex_staging.schema_migrations ORDER BY name');
  if(applied.length>migrations.length||applied.some((r,i)=>r.name!==migrations[i].name||r.checksum!==migrations[i].checksum))throw new Error('Migration history or checksum mismatch');
  for(const m of migrations.slice(applied.length)){await client.query(m.sql);await client.query('INSERT INTO codex_staging.schema_migrations(name,checksum) VALUES($1,$2)',[m.name,m.checksum])}
  await client.query(`GRANT USAGE ON SCHEMA public,codex_staging TO codex_staging_app;
   GRANT SELECT ON ALL TABLES IN SCHEMA public TO codex_staging_app;
   GRANT SELECT,INSERT,UPDATE,DELETE ON codex_staging.accounts,codex_staging.sessions,codex_staging.review_tasks TO codex_staging_app;
   GRANT SELECT,INSERT ON codex_staging.audit_events TO codex_staging_app;
   GRANT SELECT ON codex_staging.schema_migrations TO codex_staging_app;
   GRANT USAGE,SELECT ON ALL SEQUENCES IN SCHEMA codex_staging TO codex_staging_app`);
  await client.query('COMMIT');transaction=false;return{applied:migrations.length-applied.length,total:migrations.length};
 }catch(e){if(transaction)await client.query('ROLLBACK');throw e}
 finally{if(client){await client.query('SELECT pg_advisory_unlock(746182341)').catch(()=>{});client.release()}await pool.end()}
}
