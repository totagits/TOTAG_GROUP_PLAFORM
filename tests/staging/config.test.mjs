import { testPostgresUrl } from '../fixtures/pg-url.mjs';
import test from'node:test';
import assert from'node:assert/strict';
import{config}from'../../staging/config.mjs';
const base={NODE_ENV:'production',APP_ENV:'codex-staging',PORT:'3000',HOST:'0.0.0.0',PUBLIC_BASE_URL:'https://totag-codex-staging.totaggroup.com',ACCESS_TOKEN_TTL_SECONDS:'900',JWT_SECRET:'r'.repeat(64),STAGING_DATABASE_HOST:'db',DATABASE_URL:testPostgresUrl('postgresql://db/totag_codex_staging', 'codex_staging_app', 'random'),STAGING_MIGRATION_MODE:'verify'};
test('strict staging runtime contract',()=>{assert.equal(config(base).ttl,900)});
for(const key of Object.keys(base))test('missing '+key+' rejected without values',()=>{const e={...base};delete e[key];assert.throws(()=>config(e),/Invalid staging configuration/)});
for(const [key,value]of [
 ['DATABASE_URL',testPostgresUrl('postgresql://production/totag_codex_staging', 'codex_staging_app', 'confidential')],
 ['DATABASE_URL',testPostgresUrl('postgresql://db/totag_codex_staging', 'postgres', 'confidential')],
 ['DATABASE_URL',testPostgresUrl('postgresql://db/production', 'codex_staging_app', 'confidential')],
 ['DATABASE_URL',testPostgresUrl('postgresql://db/totag_codex_staging?host=production', 'codex_staging_app', 'confidential')],
 ['PUBLIC_BASE_URL','https://totaggroup.com'],['APP_ENV','production'],['ACCESS_TOKEN_TTL_SECONDS','3600'],['JWT_SECRET','change-me'.repeat(10)],
 ['STRIPE_SECRET_KEY','confidential'],['SMTP_PASSWORD','confidential'],['MIGRATION_DATABASE_URL',testPostgresUrl('postgresql://db/totag_codex_staging', 'postgres', 'confidential')],['STAGING_MIGRATION_MODE','auto']
])test('unsafe '+key+' rejected',()=>{try{config({...base,[key]:value});assert.fail('accepted')}catch(e){assert.match(e.message,/Invalid staging configuration/);assert.ok(!e.message.includes('confidential'))}});
