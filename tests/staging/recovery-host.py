"""Disposable GitHub runner only: actual systemd + Nginx + Compose replacement.

No browser/session credentials, live hosts or production databases are inputs.
"""
import argparse
import base64
import grp
import http.client
import json
import os
from pathlib import Path
import secrets
import shutil
import ssl
import subprocess
import sys
import time

ROOT = Path('/opt/totag-codex-staging')
NGINX = ROOT / 'nginx'
SOURCE = ROOT / 'source/scripts/codex'
RECEIPT = NGINX / 'recovery.json'
UPSTREAM = NGINX / 'upstream.conf'
checks = []


def run(*args, check=True, input=None):
    result = subprocess.run(args, input=input, capture_output=True, text=True, timeout=100)
    if check and result.returncode:
        # Lifecycle commands contain only synthetic resource names and private env-file paths,
        # never secret argument values. Do not print docker inspect stdout/environment.
        if args[0] == 'docker':
            print('CI_DOCKER_LIFECYCLE_ERROR ' + result.stderr.strip()[-2000:], flush=True)
        raise RuntimeError('CI command failed: ' + ' '.join(args[:2]))
    return result


def inspect(container):
    return json.loads(run('docker', 'inspect', container).stdout)[0]


def wait_until(predicate, seconds=85):
    deadline = time.monotonic() + seconds
    while time.monotonic() < deadline:
        try:
            value = predicate()
            if value:
                return value
        except Exception:
            pass
        time.sleep(1)
    raise RuntimeError('CI recovery condition timed out')


def record(name):
    checks.append(name)
    print('RECOVERY_CHECK ' + name, flush=True)


def main():
    if os.environ.get('GITHUB_ACTIONS') != 'true' or os.geteuid() != 0:
        raise RuntimeError('Disposable administrator GitHub runner required')
    parser = argparse.ArgumentParser()
    parser.add_argument('--image', required=True)
    parser.add_argument('--env-file', required=True)
    parser.add_argument('--compose-file', required=True)
    args = parser.parse_args()
    compose = ['docker', 'compose', '--env-file', args.env_file, '-f', 'docker-compose.codex-staging.yml', '-f', args.compose_file]

    def current():
        return run(*compose, 'ps', '--all', '--quiet', 'codex-app').stdout.strip()

    def https():
        client = http.client.HTTPSConnection('127.0.0.1', 18443, timeout=4, context=ssl._create_unverified_context())
        try:
            client.request('GET', '/health/ready', headers={'Authorization': 'Basic ' + gate, 'Host': 'totag-codex-staging.totaggroup.com'})
            reply = client.getresponse()
            body = reply.read(8192)
            return reply.status, reply.getheader('X-Codex-Isolation-Generation'), reply.getheader('X-Unrelated'), body
        finally:
            client.close()

    def recovered(identifier):
        if not RECEIPT.exists():
            return False
        receipt = json.loads(RECEIPT.read_text())
        if receipt.get('container') != identifier or not receipt.get('ready') or receipt.get('routing') != 'namespace-pinned-unix':
            return False
        actual = inspect(identifier)
        if receipt['snapshot'] != [identifier, actual['State']['Pid'], actual['State']['StartedAt'], actual['RestartCount']]:
            return False
        status, generation, unrelated, body = https()
        return status == 200 and generation == receipt['generation'] and not unrelated and json.loads(body) == {'status': 'ready'}

    def stop_recovery():
        run('systemctl', 'stop', 'totag-codex-recovery.timer', 'totag-codex-recovery.service')

    def start_timer():
        run('systemctl', 'start', 'totag-codex-recovery.timer')

    try:
        for directory in (ROOT, NGINX, SOURCE, SOURCE / 'nginx'):
            directory.mkdir(parents=True, exist_ok=True)
            directory.chmod(0o755)
            os.chown(directory, 0, 0)
        # Root-owned staging checkout fixtures. The production installer is exercised unchanged.
        for name in ['isolate-staging.py', 'refresh-staging-nginx.py', 'staging-relay.py', 'install-staging-recovery.sh']:
            shutil.copyfile(Path('scripts/codex') / name, SOURCE / name)
            (SOURCE / name).chmod(0o644)
        for source in Path('scripts/codex/nginx').iterdir():
            shutil.copyfile(source, SOURCE / 'nginx' / source.name)
            (SOURCE / 'nginx' / source.name).chmod(0o644)
        (ROOT / 'source').chmod(0o755)
        (ROOT / 'source/scripts').chmod(0o755)
        for unit in ['totag-codex-recovery.service', 'totag-codex-recovery.timer', 'totag-codex-relay@.service']:
            shutil.copyfile(SOURCE / 'nginx' / unit, Path('/etc/systemd/system') / unit)
        for unit in ['totag-codex-recovery.service', 'totag-codex-relay@.service']:
            dropin = Path('/etc/systemd/system') / (unit + '.d')
            dropin.mkdir(exist_ok=True)
            content = '[Service]\nEnvironment=GITHUB_ACTIONS=true\n'
            if unit == 'totag-codex-recovery.service':
                content += 'ExecStart=\nExecStart=/usr/bin/python3 ' + str(SOURCE / 'refresh-staging-nginx.py') + ' --apply --ci\n'
            (dropin / 'ci.conf').write_text(content)
        identifier = current()
        old = inspect(identifier)
        address = old['NetworkSettings']['Networks']['totag-codex-staging-data']['IPAddress']
        UPSTREAM.write_text('server ' + address + ':3000; # Codex staging only\n')
        UPSTREAM.chmod(0o644)
        secret = secrets.token_urlsafe(32)
        gate = base64.b64encode(('review:' + secret).encode()).decode()
        verifier = run('openssl', 'passwd', '-apr1', '-stdin', input=secret + '\n').stdout.strip()
        password_file = NGINX / 'ci-htpasswd'
        password_file.write_text('review:' + verifier + '\n')
        password_file.chmod(0o640)
        os.chown(password_file, 0, grp.getgrnam('www-data').gr_gid)
        run('openssl', 'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', str(NGINX / 'ci-key.pem'),
            '-out', str(NGINX / 'ci-cert.pem'), '-days', '1', '-subj', '/CN=codex-staging.invalid')
        configuration = f'''user www-data;
pid /run/nginx.pid;
error_log /var/log/nginx/codex-ci-error.log;
events {{}}
http {{
 access_log off;
 upstream totag_codex_staging {{ include {UPSTREAM}; keepalive 8; }}
 server {{
  listen 127.0.0.1:18443 ssl;
  server_name totag-codex-staging.totaggroup.com;
  ssl_certificate {NGINX}/ci-cert.pem;
  ssl_certificate_key {NGINX}/ci-key.pem;
  auth_basic "Synthetic staging";
  auth_basic_user_file {password_file};
  location / {{ include {SOURCE}/nginx/staging-location.conf; }}
 }}
}}
'''
        Path('/etc/nginx/nginx.conf').write_text(configuration)
        run('nginx', '-t')
        run('systemctl', 'daemon-reload')
        run('systemctl', 'restart', 'nginx')
        run('bash', str(SOURCE / 'install-staging-recovery.sh'))
        wait_until(lambda: recovered(identifier))
        record('real existing recovery installer, Nginx Basic and namespace relay reach current ready container')
        receipt = json.loads(RECEIPT.read_text())
        relay_pid = int(run('systemctl', 'show', '--property=MainPID', '--value', 'totag-codex-relay@' + receipt['generation'][:32] + '.service').stdout)
        assert os.readlink(f'/proc/{relay_pid}/ns/net') == os.readlink(f"/proc/{inspect(identifier)['State']['Pid']}/ns/net")
        uid_line = next(l for l in Path(f'/proc/{relay_pid}/status').read_text().splitlines() if l.startswith('Uid:'))
        assert all(value == '1000' for value in uid_line.split()[1:])
        status_lines = Path(f'/proc/{relay_pid}/status').read_text().splitlines()
        assert all(value == '1000' for value in next(l for l in status_lines if l.startswith('Gid:')).split()[1:])
        assert int(next(l for l in status_lines if l.startswith('CapEff:')).split()[1], 16) == 0
        record('relay permanently UID1000 and pinned to exact application namespace')

        stop_recovery()
        permit = ROOT / 'isolation/permit.json'
        old_inode = permit.stat().st_ino
        permit.chmod(0o600)
        failed = run('docker', 'exec', '--user', '1000:1000', identifier, 'node', '--input-type=module', '-e',
                     "import{checkIsolation}from'./staging/isolation.mjs';try{await checkIsolation();process.exit(1)}catch(e){if(e.code!=='EACCES')process.exit(2)}", check=False)
        assert failed.returncode == 0
        assert https()[0] == 503
        run('docker', 'restart', identifier)
        start_timer()
        wait_until(lambda: recovered(identifier))
        assert (permit.stat().st_uid, permit.stat().st_gid, permit.stat().st_mode & 0o777) == (0, 0, 0o644)
        assert permit.stat().st_ino != old_inode
        record('actual root0600 unreadable permit and application restart recover automatically under service UMask0077')
        run('docker', 'exec', '--user', '1000:1000', identifier, 'node', '--input-type=module', '-e',
            "import fs from'node:fs/promises';if(process.getuid()!==1000||process.getgid()!==1000)process.exit(1);await fs.readFile('/app/isolation/permit.json');for(const op of [()=>fs.writeFile('/app/isolation/permit.json','forged'),()=>fs.unlink('/app/isolation/permit.json'),()=>fs.rename('/app/isolation/permit.json','/app/isolation/forged')]){let denied=false;try{await op()}catch{denied=true}if(!denied)process.exit(1)}")
        record('actual UID1000 GID1000 reads root0644 permit but cannot write unlink rename or forge through read-only mount')

        stop_recovery()
        stale = json.loads(permit.read_text())
        stale['namespace'] = 'net:[1]'
        stale['bootId'] = 'stale-host-boot'
        permit.write_text(json.dumps(stale))
        assert https()[0] == 503
        run('docker', 'restart', identifier)
        start_timer()
        wait_until(lambda: recovered(identifier))
        record('stale namespace and host boot permit rejected; actual restart and timer restore matching generation')

        stop_recovery()
        old = inspect(identifier)
        old_address = old['NetworkSettings']['Networks']['totag-codex-staging-data']['IPAddress']
        old_generation = json.loads(RECEIPT.read_text())['generation']
        run(*compose, 'rm', '--stop', '--force', 'codex-app')
        run('docker', 'run', '-d', '--name', 'codex-reassignment-standin', '--network', 'totag-codex-staging-data', '--ip', old_address,
            '--entrypoint', 'node', args.image, '-e', "require('http').createServer((q,r)=>{r.setHeader('X-Unrelated','true');r.end(JSON.stringify({status:'ready'}))}).listen(3000,'0.0.0.0')")
        def standin_ready():
            client = http.client.HTTPConnection(old_address, 3000, timeout=2)
            try:
                client.request('GET', '/')
                reply = client.getresponse()
                return reply.status == 200 and reply.getheader('X-Unrelated') == 'true'
            finally:
                client.close()
        wait_until(standin_ready, 15)
        status, _, unrelated, _ = https()
        assert status != 200 and not unrelated
        record('old upstream cannot reach unrelated fake-ready HTTP server after exact Docker IP reassignment')
        run(*compose, 'up', '--detach', '--no-build', '--pull', 'never', 'codex-app')
        replacement = current()
        assert replacement != identifier
        result = run('systemctl', 'start', 'totag-codex-recovery.service', check=False)
        assert result.returncode != 0 and not RECEIPT.exists()
        assert 'unavailable.sock' in UPSTREAM.read_text()
        record('unexpected private-network member fails service and closes upstream without a stale success receipt')
        run('docker', 'rm', '-f', 'codex-reassignment-standin')
        start_timer()
        wait_until(lambda: recovered(replacement))
        assert json.loads(RECEIPT.read_text())['generation'] != old_generation
        record('actual Compose replacement recovers using installed timer alone; HTTPS route matches new full container identity')

        stop_recovery()
        run('docker', 'stop', 'codex-readiness-db')
        result = run('systemctl', 'start', 'totag-codex-recovery.service', check=False)
        assert result.returncode != 0 and not RECEIPT.exists() and 'unavailable.sock' in UPSTREAM.read_text()
        record('HTTP process with unavailable database cannot produce recovery success; readiness failure exits nonzero and closes Nginx')
        run('docker', 'start', 'codex-readiness-db')
        start_timer()
        wait_until(lambda: recovered(replacement))
        record('database readiness restoration triggers automatic recovery without initialization or credential changes')
        evidence = {'checks': checks, 'passed': len(checks), 'scope': 'disposable GitHub Linux host; actual systemd timer, Nginx, Docker Compose and PostgreSQL16',
                    'productionLikeUid': 1000, 'productionLikeGid': 1000, 'serviceUmask': '0077', 'permitMode': '0644', 'relaySocketMode': '0660',
                    'source': os.environ['CODEX_SOURCE_SHA']}
        Path('staging-recovery-evidence.json').write_text(json.dumps(evidence, indent=2) + '\n')
        print('STAGING_RECOVERY_EVIDENCE ' + json.dumps(evidence), flush=True)
    except Exception:
        print(run('journalctl', '--no-pager', '-u', 'totag-codex-recovery.service', '-n', '20', '-o', 'cat', check=False).stdout, flush=True)
        print(run('journalctl', '--no-pager', '-u', 'totag-codex-relay@*', '-n', '10', '-o', 'cat', check=False).stdout, flush=True)
        raise
    finally:
        run('systemctl', 'stop', 'totag-codex-recovery.timer', 'totag-codex-recovery.service', check=False)
        for state in NGINX.glob('relay-*.json'):
            instance = state.stem.removeprefix('relay-')
            run('systemctl', 'stop', 'totag-codex-relay@' + instance + '.service', check=False)
        run('systemctl', 'stop', 'nginx', check=False)
        run('docker', 'rm', '-f', 'codex-reassignment-standin', check=False)


if __name__ == '__main__':
    main()
