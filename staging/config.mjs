export const roles=['staging_admin','finance_reviewer','hr_manager','catering_manager','employee','auditor'];
export function config(env=process.env){
 const fail=k=>{throw new Error('Invalid staging configuration: '+k)};
 for(const k of ['NODE_ENV','APP_ENV','PORT','HOST','PUBLIC_BASE_URL','ACCESS_TOKEN_TTL_SECONDS','DATABASE_URL','JWT_SECRET','STAGING_DATABASE_HOST','STAGING_MIGRATION_MODE'])if(!env[k])fail(k);
 if(env.NODE_ENV!=='production'||env.APP_ENV!=='codex-staging')fail('APP_ENV/NODE_ENV');
 if(env.PUBLIC_BASE_URL!=='https://totag-codex-staging.totaggroup.com')fail('PUBLIC_BASE_URL');
 if(!['127.0.0.1','0.0.0.0'].includes(env.HOST)||!/^\d+$/.test(env.PORT)||+env.PORT<1||+env.PORT>65535)fail('HOST/PORT');
 if(!/^\d+$/.test(env.ACCESS_TOKEN_TTL_SECONDS)||+env.ACCESS_TOKEN_TTL_SECONDS<60||+env.ACCESS_TOKEN_TTL_SECONDS>900)fail('ACCESS_TOKEN_TTL_SECONDS');
 if(env.JWT_SECRET.length<48||/^(dev|change|replace|example|test|synthetic)/i.test(env.JWT_SECRET))fail('JWT_SECRET');
 if(!['verify','apply'].includes(env.STAGING_MIGRATION_MODE))fail('STAGING_MIGRATION_MODE');
 for(const k of Object.keys(env))if(/^(STRIPE|SENDGRID|SMTP|RESEND|PAYSTACK|PAYPAL|MTN|ORANGE|REPLIT_CONNECTORS|LIVE_PAYMENT|PRODUCTION_DATABASE)/i.test(k)&&env[k])fail(k);
 function database(value,role,field){let u;try{u=new URL(value)}catch{fail(field)}if(!['postgres:','postgresql:'].includes(u.protocol)||u.hostname!==env.STAGING_DATABASE_HOST||u.pathname!=='/totag_codex_staging'||decodeURIComponent(u.username)!==role||!u.password||u.search||u.hash||(u.port&&u.port!=='5432'))fail(field);return value}
 const c={port:+env.PORT,host:env.HOST,origin:env.PUBLIC_BASE_URL,ttl:+env.ACCESS_TOKEN_TTL_SECONDS,secret:env.JWT_SECRET,mode:env.STAGING_MIGRATION_MODE,database:database(env.DATABASE_URL,'codex_staging_app','DATABASE_URL')};
 if(env.MIGRATION_DATABASE_URL)c.migrationDatabase=database(env.MIGRATION_DATABASE_URL,'codex_staging_migrator','MIGRATION_DATABASE_URL');
 if(c.mode==='apply'&&!c.migrationDatabase)fail('MIGRATION_DATABASE_URL');
 return Object.freeze(c);
}
