import{config}from'./config.mjs';
import{poolFor,ready,migrate}from'./database.mjs';
import{createApp}from'./server.mjs';
import{waitForIsolation,checkIsolation}from'./isolation.mjs';
try{
 const c=config();
 await waitForIsolation();
 if(c.mode==='apply')console.log(JSON.stringify({event:'staging_migration_complete',...await migrate(c.migrationDatabase)}));
 const pool=poolFor(c.database);await ready(pool);const app=await createApp(c,pool,{verifyIsolation:checkIsolation});
 const server=app.listen(c.port,c.host,()=>console.log(JSON.stringify({event:'staging_started',port:c.port,integrations:'disabled'})));
 const stop=()=>server.close(()=>pool.end().then(()=>process.exit(0)));
 process.on('SIGTERM',stop);process.on('SIGINT',stop);
}catch(e){console.error(JSON.stringify({event:'staging_startup_failed',reason:/^Invalid staging configuration:/.test(e.message)?e.message:'Database migration, readiness or application initialization failed',permitCode:/^PERMIT_(NOT_READABLE|MISSING|UNSAFE_FILE|INVALID|IDENTITY_MISMATCH)$/.test(e.code||'')?e.code:undefined,sqlstate:/^[A-Z0-9]{5}$/.test(e.code||'')?e.code:undefined}));process.exit(1)}
