#!/usr/bin/env bash
set -euo pipefail
# Only disposable, specifically named CI resources. No production hosts.
test "${GITHUB_ACTIONS:-}" = "true"
image=codex-staging-readiness:ci
network=coolify
permitdir=/opt/totag-codex-staging/isolation
other=codex-readiness-other
envfile="$RUNNER_TEMP/codex-staging.env"
composefile="$RUNNER_TEMP/codex-compose-test.json"
cleanup() {
 if test -f "$composefile"; then docker compose --env-file "$envfile" -f docker-compose.codex-staging.yml -f "$composefile" rm --stop --force codex-app >/dev/null 2>&1 || true; fi
 if test -n "${app_container:-}"; then docker rm -f "$app_container" >/dev/null 2>&1 || true; fi
 docker rm -f codex-readiness-app codex-readiness-db codex-production-standin codex-migration-rehearsal >/dev/null 2>&1 || true
 docker network rm totag-codex-staging-data "$network" "$other" >/dev/null 2>&1 || true
 rm -f "$envfile" "$composefile"
}
trap cleanup EXIT
node --input-type=module - "$envfile" <<'NODE'
import fs from 'node:fs';
import {randomBytes} from 'node:crypto';
import bcrypt from 'bcrypt';
const secret=()=>randomBytes(48).toString('hex');
const app=secret(),migrator=secret(),root=secret();
const fixtureConnection=(username, password)=>{
  const url=new URL('postgresql://codex-readiness-db:5432/totag_codex_staging');
  url.username=username;
  url.password=password;
  return url.href;
};
const env={NODE_ENV:'production',APP_ENV:'codex-staging',PORT:'3000',HOST:'0.0.0.0',PUBLIC_BASE_URL:'https://totag-codex-staging.totaggroup.com',ACCESS_TOKEN_TTL_SECONDS:'900',JWT_SECRET:secret(),STAGING_DATABASE_HOST:'codex-readiness-db',STAGING_MIGRATION_MODE:'verify',DATABASE_URL:fixtureConnection('codex_staging_app',app),MIGRATION_DATABASE_URL:fixtureConnection('codex_staging_migrator',migrator),POSTGRES_PASSWORD:root,POSTGRES_USER:'postgres',POSTGRES_DB:'totag_codex_staging',CODEX_STAGING_BOOTSTRAP_URL:fixtureConnection('postgres',root)};
env.CODEX_STAGING_COOLIFY_APPLICATION_ID='42';
// Single quotes preserve the existing hash's dollar signs in a Compose env file.
env.CODEX_STAGING_BASIC_AUTH_USERS="'review:"+bcrypt.hashSync(secret(),10)+"'";
fs.writeFileSync(process.argv[2],Object.entries(env).map(([k,v])=>k+'='+v).join('\n')+'\n',{mode:0o600});
NODE
docker build --tag "$image" .
test "$(docker image inspect "$image" --format '{{.Config.User}}')" = node
docker network create "$network" >/dev/null
docker network create --internal "$other" >/dev/null
# Separate empty-database rehearsal of the password-free local maintenance channel.
docker run -d --name codex-migration-rehearsal --network "$other" --env-file "$envfile" postgres:16-alpine >/dev/null
# The official image's temporary initialization server listens on Unix sockets only.
# Wait for the final TCP listener and fail explicitly if it never starts.
ready=false
for i in {1..60}; do
 if docker exec codex-migration-rehearsal pg_isready -h 127.0.0.1 -U postgres -d totag_codex_staging >/dev/null 2>&1; then ready=true; break; fi
 sleep 1
done
test "$ready" = true || { echo 'codex-migration-rehearsal: final PostgreSQL TCP listener not ready'; exit 1; }
docker exec codex-migration-rehearsal psql -X -U postgres -d totag_codex_staging -v ON_ERROR_STOP=1 -c 'CREATE ROLE codex_staging_migrator LOGIN; CREATE ROLE codex_staging_app LOGIN; REVOKE ALL ON DATABASE totag_codex_staging FROM PUBLIC; GRANT CONNECT,CREATE ON DATABASE totag_codex_staging TO codex_staging_migrator; GRANT CONNECT ON DATABASE totag_codex_staging TO codex_staging_app; REVOKE CREATE ON SCHEMA public FROM PUBLIC; GRANT USAGE,CREATE ON SCHEMA public TO codex_staging_migrator;'
python3 scripts/codex/migrate-staging-container.py --ci --apply --expected-commit "$CODEX_SOURCE_SHA"
python3 scripts/codex/migrate-staging-container.py --ci --apply --expected-commit "$CODEX_SOURCE_SHA"
# Journal tampering must fail with no subsequent migration success.
docker exec codex-migration-rehearsal psql -X -U postgres -d totag_codex_staging -c "UPDATE codex_staging.schema_migrations SET checksum='tampered'"
if python3 scripts/codex/migrate-staging-container.py --ci --apply --expected-commit "$CODEX_SOURCE_SHA"; then exit 1; fi
docker run -d --name codex-readiness-db --network "$network" --env-file "$envfile" postgres:16-alpine >/dev/null
# The official image's temporary initialization server listens on Unix sockets only.
# Wait for the final TCP listener and fail explicitly if it never starts.
ready=false
for i in {1..60}; do
 if docker exec codex-readiness-db pg_isready -h 127.0.0.1 -U postgres -d totag_codex_staging >/dev/null 2>&1; then ready=true; break; fi
 sleep 1
done
test "$ready" = true || { echo 'codex-readiness-db: final PostgreSQL TCP listener not ready'; exit 1; }
docker run --rm --network "$network" --env-file "$envfile" -e CODEX_SOURCE_SHA="$CODEX_SOURCE_SHA" -v "$PWD/tests/staging:/app/tests/staging:ro" "$image" node --test tests/staging/integration.test.mjs | tee "$RUNNER_TEMP/staging-test.log"
node --input-type=module - "$RUNNER_TEMP/staging-test.log" <<'NODE'
import fs from 'node:fs';
const line=fs.readFileSync(process.argv[2],'utf8').split('\n').find(l=>l.includes('STAGING_EVIDENCE {'));
if(!line)throw Error('Missing deployment evidence');
const report=JSON.parse(line.slice(line.indexOf('STAGING_EVIDENCE ')+17));
fs.writeFileSync('staging-readiness-evidence.json',JSON.stringify(report,null,2)+'\n');
NODE
# Start the actual staging Compose definition using disposable external networks.
# Only its image tag and host test directory differ; no additional Compose service.
# The disposable hosted runner's /opt is writable for tool installation; mirror
# the trusted administrator-owned VPS ancestors before exercising the controller.
sudo install -d -o root -g root -m 0755 /opt /opt/totag-codex-staging "$permitdir"
# Explicit fixture subnet permits deterministic reassignment of the exact old IP.
# This creates only the disposable CI network; no deployed network is changed.
docker network create --internal --subnet 172.29.197.0/24 --label totag.codex.scope=staging totag-codex-staging-data >/dev/null
node --input-type=module - "$composefile" "$image" "$permitdir" <<'NODE'
import fs from 'node:fs';
fs.writeFileSync(process.argv[2],JSON.stringify({services:{'codex-app':{
 image:process.argv[3],volumes:[{type:'bind',source:process.argv[4],target:'/app/isolation',read_only:true,bind:{create_host_path:false}}]
}}}));
NODE
compose=(docker compose --env-file "$envfile" -f docker-compose.codex-staging.yml -f "$composefile")
"${compose[@]}" config --quiet
"${compose[@]}" up --detach --no-build --pull never codex-app
app_container="$("${compose[@]}" ps --all --quiet codex-app)"
test -n "$app_container"
# No isolation permit means no listener, even with the database network attached.
docker exec "$app_container" node --input-type=module -e "try{await fetch('http://127.0.0.1:3000/health/ready');process.exit(1)}catch{console.log('Missing permit keeps listener closed')}"
# Inspect only this test container; do not print rendered labels or environment.
node --input-type=module - "$app_container" "$envfile" <<'NODE'
import fs from 'node:fs';import assert from 'node:assert/strict';import{execFileSync}from'node:child_process';
const app=JSON.parse(execFileSync('docker',['inspect',process.argv[2]],{encoding:'utf8'}))[0];
const labels=app.Config.Labels,uuid='jdgcokfvxgxdzfowwwelspet';
assert.equal(labels['com.docker.compose.project'],uuid);assert.equal(labels['com.docker.compose.service'],'codex-app');
assert.equal(labels['totag.codex.application'],uuid);assert.equal(labels['coolify.applicationUuid'],uuid);
assert.ok(!Object.keys(labels).some(k=>k.startsWith('traefik.')));
assert.equal(app.Mounts.find(m=>m.Destination==='/app/isolation').RW,false);
assert.equal(app.Config.User,'node');assert.deepEqual(app.HostConfig.CapDrop,['ALL']);
assert.ok(!Object.values(app.NetworkSettings.Ports||{}).some(Boolean));
console.log('Compose-generated identity, host Nginx ownership, nonroot and read-only mount verified');
NODE
if docker exec --user 0 "$app_container" sh -c 'touch /app/isolation/readwrite-probe' 2>/dev/null; then
 echo 'Read-only bind enforcement failed'; exit 1
fi
sudo -E python3 scripts/codex/isolate-staging.py --ci --apply --permit-directory "$permitdir" --wait-seconds 15
for i in {1..20}; do
 if docker exec "$app_container" curl --fail --silent http://127.0.0.1:3000/health/ready >/dev/null; then break; fi
 sleep 1
done
docker exec "$app_container" curl --fail --silent http://127.0.0.1:3000/health/ready
docker exec "$app_container" node --input-type=module -e "if(process.getuid()===0)process.exit(1); console.log('Nonroot runtime verified')"
# Synthetic production stand-in on the SAME proxy bridge; never probe production.
docker run -d --name codex-production-standin --network "$network" --entrypoint node "$image" -e "require('net').createServer(s=>s.end()).listen(5432,'0.0.0.0')" >/dev/null
standin_ip="$(docker inspect codex-production-standin --format '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}')"
docker exec "$app_container" node --input-type=module -e "import net from 'node:net'; const s=net.connect(5432,process.argv[1]);s.setTimeout(2000);s.on('connect',()=>{console.error('Isolation failed');s.destroy();process.exit(1)});s.on('error',()=>process.exit(0));s.on('timeout',()=>{s.destroy();process.exit(0)});" "$standin_ip"
# Real host Nginx/systemd timer, namespace relay, replacement and UID1000 regressions.
sudo -E python3 tests/staging/recovery-host.py --image "$image" --env-file "$envfile" --compose-file "$composefile"
app_container="$("${compose[@]}" ps --all --quiet codex-app)"
# Wrong database/role configuration must fail before opening a port.
if docker run --rm --network "$network" --env-file "$envfile" -e APP_ENV=production "$image"; then
 echo 'Unsafe environment unexpectedly started'; exit 1
fi
docker stop codex-readiness-db >/dev/null
docker exec "$app_container" node --input-type=module -e "const r=await fetch('http://127.0.0.1:3000/health/ready');if(r.status!==503)process.exit(1);const l=await fetch('http://127.0.0.1:3000/health/live');if(l.status!==200)process.exit(1);console.log('Live process detects stopped database')"
node --input-type=module - <<'NODE'
import fs from 'node:fs';
const p='staging-readiness-evidence.json',r=JSON.parse(fs.readFileSync(p,'utf8'));
r.imageChecks=['Docker build','actual staging Compose config accepted','Compose-generated identity labels bound to original UUID','read-only bind denies writes even as container root','host Nginx exclusively owns the Basic gate','missing permit keeps listener closed','nonroot default runtime','default entrypoint health200','same-proxy-bridge synthetic production stand-in blocked by namespace policy','repeat policy apply and restart recovery','invalid environment exits nonzero','stopped PostgreSQL readiness503/liveness200'];
r.source=process.env.CODEX_SOURCE_SHA;
r.recovery=JSON.parse(fs.readFileSync('staging-recovery-evidence.json','utf8'));
fs.writeFileSync(p,JSON.stringify(r,null,2)+'\n');
console.log('STAGING_FINAL_EVIDENCE '+JSON.stringify(r));
NODE
