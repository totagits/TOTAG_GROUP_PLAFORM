#!/usr/bin/env bash
set -euo pipefail
# Only disposable, specifically named CI resources. No production hosts.
test "${GITHUB_ACTIONS:-}" = "true"
image=codex-staging-readiness:ci
network=coolify
permitdir="$RUNNER_TEMP/codex-staging-isolation"
other=codex-readiness-other
envfile="$RUNNER_TEMP/codex-staging.env"
cleanup() {
 docker rm -f codex-readiness-app codex-readiness-db codex-production-standin codex-migration-rehearsal >/dev/null 2>&1 || true
 docker network rm totag-codex-staging-data "$network" "$other" >/dev/null 2>&1 || true
 rm -f "$envfile"
}
trap cleanup EXIT
node --input-type=module - "$envfile" <<'NODE'
import fs from 'node:fs';
import {randomBytes} from 'node:crypto';
const secret=()=>randomBytes(48).toString('hex');
const app=secret(),migrator=secret(),root=secret();
const env={NODE_ENV:'production',APP_ENV:'codex-staging',PORT:'3000',HOST:'0.0.0.0',PUBLIC_BASE_URL:'https://totag-codex-staging.totaggroup.com',ACCESS_TOKEN_TTL_SECONDS:'900',JWT_SECRET:secret(),STAGING_DATABASE_HOST:'codex-readiness-db',STAGING_MIGRATION_MODE:'verify',DATABASE_URL:'postgresql://codex_staging_app:'+app+'@codex-readiness-db:5432/totag_codex_staging',MIGRATION_DATABASE_URL:'postgresql://codex_staging_migrator:'+migrator+'@codex-readiness-db:5432/totag_codex_staging',POSTGRES_PASSWORD:root,POSTGRES_USER:'postgres',POSTGRES_DB:'totag_codex_staging',CODEX_STAGING_BOOTSTRAP_URL:'postgresql://postgres:'+root+'@codex-readiness-db:5432/totag_codex_staging'};
fs.writeFileSync(process.argv[2],Object.entries(env).map(([k,v])=>k+'='+v).join('\n')+'\n',{mode:0o600});
NODE
docker build --tag "$image" .
test "$(docker image inspect "$image" --format '{{.Config.User}}')" = node
docker network create "$network" >/dev/null
docker network create --internal "$other" >/dev/null
# Separate empty-database rehearsal of the password-free local maintenance channel.
docker run -d --name codex-migration-rehearsal --network "$other" --env-file "$envfile" postgres:16-alpine >/dev/null
for i in {1..30}; do
 if docker exec codex-migration-rehearsal pg_isready -U postgres -d totag_codex_staging >/dev/null 2>&1; then break; fi
 sleep 1
done
docker exec codex-migration-rehearsal psql -X -U postgres -d totag_codex_staging -v ON_ERROR_STOP=1 -c 'CREATE ROLE codex_staging_migrator LOGIN; CREATE ROLE codex_staging_app LOGIN; REVOKE ALL ON DATABASE totag_codex_staging FROM PUBLIC; GRANT CONNECT,CREATE ON DATABASE totag_codex_staging TO codex_staging_migrator; GRANT CONNECT ON DATABASE totag_codex_staging TO codex_staging_app; REVOKE CREATE ON SCHEMA public FROM PUBLIC; GRANT USAGE,CREATE ON SCHEMA public TO codex_staging_migrator;'
python3 scripts/codex/migrate-staging-container.py --ci --apply --expected-commit "$CODEX_SOURCE_SHA"
python3 scripts/codex/migrate-staging-container.py --ci --apply --expected-commit "$CODEX_SOURCE_SHA"
# Journal tampering must fail with no subsequent migration success.
docker exec codex-migration-rehearsal psql -X -U postgres -d totag_codex_staging -c "UPDATE codex_staging.schema_migrations SET checksum='tampered'"
if python3 scripts/codex/migrate-staging-container.py --ci --apply --expected-commit "$CODEX_SOURCE_SHA"; then exit 1; fi
docker run -d --name codex-readiness-db --network "$network" --env-file "$envfile" postgres:16-alpine >/dev/null
for i in {1..30}; do
 if docker exec codex-readiness-db pg_isready -U postgres -d totag_codex_staging >/dev/null 2>&1; then break; fi
 sleep 1
done
docker run --rm --network "$network" --env-file "$envfile" -e CODEX_SOURCE_SHA="$CODEX_SOURCE_SHA" -v "$PWD/tests/staging:/app/tests/staging:ro" "$image" node --test tests/staging/integration.test.mjs | tee "$RUNNER_TEMP/staging-test.log"
node --input-type=module - "$RUNNER_TEMP/staging-test.log" <<'NODE'
import fs from 'node:fs';
const line=fs.readFileSync(process.argv[2],'utf8').split('\n').find(l=>l.includes('STAGING_EVIDENCE {'));
if(!line)throw Error('Missing deployment evidence');
const report=JSON.parse(line.slice(line.indexOf('STAGING_EVIDENCE ')+17));
fs.writeFileSync('staging-readiness-evidence.json',JSON.stringify(report,null,2)+'\n');
NODE
# Default image entrypoint, readiness, process user, no automatic DDL.
mkdir -p "$permitdir"
chmod 755 "$permitdir"
docker run -d --name codex-readiness-app --network "$network" --env-file "$envfile" --mount "type=bind,src=$permitdir,dst=/app/isolation,readonly" "$image" >/dev/null
sudo -E python3 scripts/codex/isolate-staging.py --ci --apply --permit-directory "$permitdir" --wait-seconds 15
for i in {1..20}; do
 if docker exec codex-readiness-app curl --fail --silent http://127.0.0.1:3000/health/ready >/dev/null; then break; fi
 sleep 1
done
docker exec codex-readiness-app curl --fail --silent http://127.0.0.1:3000/health/ready
docker exec codex-readiness-app node --input-type=module -e "if(process.getuid()===0)process.exit(1); console.log('Nonroot runtime verified')"
# Synthetic production stand-in on the SAME proxy bridge; never probe production.
docker run -d --name codex-production-standin --network "$network" --entrypoint node "$image" -e "require('net').createServer(s=>s.end()).listen(5432,'0.0.0.0')" >/dev/null
standin_ip="$(docker inspect codex-production-standin --format '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}')"
docker exec codex-readiness-app node --input-type=module -e "import net from 'node:net'; const s=net.connect(5432,process.argv[1]);s.setTimeout(2000);s.on('connect',()=>{console.error('Isolation failed');s.destroy();process.exit(1)});s.on('error',()=>process.exit(0));s.on('timeout',()=>{s.destroy();process.exit(0)});" "$standin_ip"
# Repeated policy application and container restart/recovery must preserve isolation.
sudo -E python3 scripts/codex/isolate-staging.py --ci --apply --permit-directory "$permitdir"
docker restart codex-readiness-app >/dev/null
sudo -E python3 scripts/codex/isolate-staging.py --ci --apply --permit-directory "$permitdir" --wait-seconds 15
for i in {1..20}; do
 if docker exec codex-readiness-app curl --fail --silent http://127.0.0.1:3000/health/ready >/dev/null; then break; fi
 sleep 1
done
docker exec codex-readiness-app curl --fail --silent http://127.0.0.1:3000/health/ready
# Wrong database/role configuration must fail before opening a port.
if docker run --rm --network "$network" --env-file "$envfile" -e APP_ENV=production "$image"; then
 echo 'Unsafe environment unexpectedly started'; exit 1
fi
docker stop codex-readiness-db >/dev/null
docker exec codex-readiness-app node --input-type=module -e "const r=await fetch('http://127.0.0.1:3000/health/ready');if(r.status!==503)process.exit(1);const l=await fetch('http://127.0.0.1:3000/health/live');if(l.status!==200)process.exit(1);console.log('Live process detects stopped database')"
node --input-type=module - <<'NODE'
import fs from 'node:fs';
const p='staging-readiness-evidence.json',r=JSON.parse(fs.readFileSync(p,'utf8'));
r.imageChecks=['Docker build','nonroot default runtime','default entrypoint health200','same-proxy-bridge synthetic production stand-in blocked by namespace policy','repeat policy apply and restart recovery','invalid environment exits nonzero','stopped PostgreSQL readiness503/liveness200'];
r.source=process.env.CODEX_SOURCE_SHA;
fs.writeFileSync(p,JSON.stringify(r,null,2)+'\n');
console.log('STAGING_FINAL_EVIDENCE '+JSON.stringify(r));
NODE
