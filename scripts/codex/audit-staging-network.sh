#!/usr/bin/env bash
set -euo pipefail
# Read-only. Pass exact staging APP and DB container IDs; never prints environment.
test "$#" -eq 2 || { echo 'Usage: bash audit-staging-network.sh APP_CONTAINER_ID DB_CONTAINER_ID'; exit 1; }
[[ "$1" =~ ^[a-f0-9]{12,64}$ ]] && [[ "$2" =~ ^[a-f0-9]{12,64}$ ]] && test "$1" != "$2"
docker inspect "$1" "$2" --format '{{json .NetworkSettings}}' | python3 -c '
import json,sys,subprocess
app,db=[json.loads(line) for line in sys.stdin]
if any(v for v in (db.get("Ports") or {}).values()): raise SystemExit("FAIL: staging database has a published host port")
appnets=app["Networks"]; dbnets=db["Networks"]
if len(dbnets)!=1: raise SystemExit("FAIL: database must belong to exactly one dedicated network")
name=next(iter(dbnets))
if name not in appnets: raise SystemExit("FAIL: app and database have no dedicated shared network")
n=json.loads(subprocess.check_output(["docker","network","inspect",name]))[0]
if not n.get("Internal"): raise SystemExit("FAIL: database network is not internal")
if len(n.get("Containers",{}))!=2: raise SystemExit("FAIL: unexpected dedicated-network members")
print(json.dumps({"databasePublished":False,"dedicatedNetwork":name,"internal":True,"members":2,"applicationNetworks":list(appnets),"egressEnforcementVerified":False,"result":"HOLD: host administrator must verify staging-only egress policy on every app interface; shared proxy attachment can bypass network isolation"}))
raise SystemExit(2)
'
