#!/usr/bin/env bash
set -euo pipefail
test "$EUID" = 0
install_only=false
if test "$#" = 1 && test "$1" = --install-only; then install_only=true; else test "$#" = 0; fi
root=/opt/totag-codex-staging
test "$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)" = "$root/source/scripts/codex"
# Validate only existing staging-managed paths. No database, SSL, Basic or vhost setup.
python3 - "$root" <<'PY'
import importlib.util, pathlib, sys
root=pathlib.Path(sys.argv[1]); path=root/'source/scripts/codex/refresh-staging-nginx.py'
spec=importlib.util.spec_from_file_location('recovery',path); module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
for file in [path,root/'nginx/upstream.conf',*(root/'source/scripts/codex'/name for name in ['isolate-staging.py','staging-relay.py'])]:
    module.secure_path(file)
PY
systemctl stop totag-codex-recovery.timer totag-codex-recovery.service
for unit in totag-codex-recovery.service totag-codex-recovery.timer totag-codex-relay@.service; do
 install -o root -g root -m 0644 "$root/source/scripts/codex/nginx/$unit" "/etc/systemd/system/$unit"
done
python3 - <<'PY'
import pathlib,re,subprocess
# Nginx test mode opens the PID file O_RDWR. Allow that exact existing file,
# while retaining ProtectSystem=strict and avoiding a writable /run directory.
subprocess.run(['systemctl','is-active','--quiet','nginx'],check=True)
dump=subprocess.run(['nginx','-T'],capture_output=True,text=True,check=True).stdout
match=re.search(r'^\s*pid\s+[\"\']?([^;\"\'\s]+)[\"\']?\s*;',dump,re.MULTILINE)
path=pathlib.Path(match[1] if match else '/run/nginx.pid').resolve(strict=True)
assert re.fullmatch(r'/[A-Za-z0-9_./-]+',str(path)) and path.is_file()
for item in (path,*path.parents):
    info=item.stat();assert info.st_uid==0 and not info.st_mode&0o022
pid=subprocess.run(['systemctl','show','--property=MainPID','--value','nginx'],capture_output=True,text=True,check=True).stdout.strip()
assert int(pid)>1 and path.read_text().strip()==pid
directory=pathlib.Path('/etc/systemd/system/totag-codex-recovery.service.d')
directory.mkdir(exist_ok=True,mode=0o755)
file=directory/'nginx-pid.conf';file.write_text('[Service]\nReadWritePaths='+str(path)+'\n');file.chmod(0o644)
PY
systemctl daemon-reload
systemd-analyze verify /etc/systemd/system/totag-codex-recovery.service /etc/systemd/system/totag-codex-relay@.service
# Close the old IP-based route before any replacement can recycle its address.
python3 - "$root" <<'PY'
import importlib.util,pathlib,sys
path=pathlib.Path(sys.argv[1])/'source/scripts/codex/refresh-staging-nginx.py'
spec=importlib.util.spec_from_file_location('recovery',path);module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
module.switch(module.CLOSED)
PY
if "$install_only"; then
 systemctl enable totag-codex-recovery.timer
 echo 'Installed and old IP route closed. Recovery has not run. Start the staging timer and deploy the matching image in the existing application.'
 exit 0
fi
systemctl enable --now totag-codex-recovery.timer
if ! systemctl start totag-codex-recovery.service; then
 echo 'Recovery not ready. Timer remains enabled; deploy the matching verified image in the existing staging application. No success is claimed.' >&2
 exit 1
fi
echo 'Current staging namespace, nonroot readiness and Nginx route verified; timer enabled.'
