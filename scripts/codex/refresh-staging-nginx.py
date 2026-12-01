"""Staging-only recovery: validate identity, apply isolation, verify readiness, switch upstream.

Audit by default. No image build, deployment, migration or credential changes.
Requires the documented staging upstream include; never edits existing virtual hosts.
"""
import argparse
import importlib.util
import ipaddress
import json
import os
from pathlib import Path
import subprocess
import sys
import time
import uuid
from types import SimpleNamespace

ROOT = Path('/opt/totag-codex-staging')
UPSTREAM = ROOT / 'nginx/upstream.conf'
CLOSED = 'server 127.0.0.1:9; # Codex staging unavailable\n'
spec = importlib.util.spec_from_file_location('codex_isolation', Path(__file__).with_name('isolate-staging.py'))
isolation = importlib.util.module_from_spec(spec)
spec.loader.exec_module(isolation)


def run(*args):
    result = subprocess.run(args, capture_output=True, text=True, timeout=40)
    if result.returncode:
        raise RuntimeError('Staging recovery command failed')
    return result.stdout


def secure_path(path):
    # Validate every ancestor, not only the final path; root runs this from a timer.
    for item in (path, *path.parents):
        if item.is_symlink():
            raise RuntimeError('Symlink recovery path refused')
        info = item.stat()
        if info.st_uid != 0 or info.st_mode & 0o022:
            raise RuntimeError('Recovery paths must be root-owned and not group/world writable')
    if not path.is_file():
        raise RuntimeError('Existing staging upstream include required')


def atomic_write(path, content):
    temporary = path.with_name(path.name + '.' + uuid.uuid4().hex + '.new')
    fd = os.open(temporary, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o644)
    try:
        with os.fdopen(fd, 'w') as stream:
            stream.write(content)
            stream.flush()
            os.fsync(stream.fileno())
        os.replace(temporary, path)
        directory = os.open(path.parent, os.O_RDONLY | os.O_DIRECTORY)
        try:
            os.fsync(directory)
        finally:
            os.close(directory)
    finally:
        temporary.unlink(missing_ok=True)


def switch(content):
    secure_path(UPSTREAM)
    previous = UPSTREAM.read_text()
    if previous == content:
        return False
    atomic_write(UPSTREAM, content)
    try:
        run('nginx', '-t')
        run('systemctl', 'reload', 'nginx')
    except Exception:
        atomic_write(UPSTREAM, previous)
        # A successful reload followed by an ambiguous command result also needs rollback.
        run('nginx', '-t')
        run('systemctl', 'reload', 'nginx')
        raise
    return True


def target():
    app = isolation.app_resource(isolation.APP, 0)
    db = isolation.inspect(isolation.DATABASE)
    isolation.validate(app, db, SimpleNamespace(application=isolation.APP, database=isolation.DATABASE,
                                               permit_directory=isolation.PERMIT_DIRECTORY))
    network = json.loads(isolation.run('docker', 'network', 'inspect', isolation.NETWORK).stdout)[0]
    if not network['Internal'] or network.get('Labels', {}).get('totag.codex.scope') != 'staging':
        raise RuntimeError('Dedicated internal staging network required')
    if set(network.get('Containers', {})) != {app['Id'], db['Id']}:
        raise RuntimeError('Private network must contain exactly the staging app and database')
    address = str(ipaddress.IPv4Address(app['NetworkSettings']['Networks'][isolation.NETWORK]['IPAddress']))
    return app, address


def recover(apply=False):
    app, address = target()
    if not apply:
        return {'event': 'staging_nginx_audit', 'application': isolation.APP,
                'container': app['Id'], 'privateAddress': address, 'changed': False}
    controller = Path(__file__).with_name('isolate-staging.py')
    secure_path(controller)
    run(sys.executable, str(controller), '--apply')
    # Do not publish an unprotected/unready namespace. Re-identify after isolation and readiness.
    for attempt in range(20):
        try:
            result = json.loads(run('docker', 'exec', app['Id'], 'curl', '--fail', '--silent',
                                    '--max-time', '3', 'http://127.0.0.1:3000/health/ready'))
            if result == {'status': 'ready'}:
                break
        except Exception:
            pass
        if attempt == 19:
            raise RuntimeError('Staging readiness failed')
        time.sleep(1)
    current, current_address = target()
    if (current['Id'], current['State']['Pid'], current_address) != (app['Id'], app['State']['Pid'], address):
        raise RuntimeError('Container changed during recovery')
    changed = switch('server ' + address + ':3000; # Codex staging only\n')
    return {'event': 'staging_nginx_recovered', 'application': isolation.APP,
            'container': app['Id'], 'changed': changed, 'ready': True}


def main():
    import fcntl
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--apply', action='store_true')
    args = parser.parse_args()
    if os.geteuid() != 0:
        raise RuntimeError('Host administrator required')
    secure_path(UPSTREAM)
    if not args.apply:
        print(json.dumps(recover(False)))
        return
    fd = os.open(ROOT / 'nginx/recovery.lock', os.O_CREAT | os.O_RDWR | os.O_NOFOLLOW, 0o600)
    with os.fdopen(fd, 'w') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        try:
            print(json.dumps(recover(args.apply)))
        except Exception:
            if args.apply:
                # An absent, replaced or unready app must not leave a recycled upstream address.
                switch(CLOSED)
            raise


if __name__ == '__main__':
    try:
        main()
    except Exception:
        print(json.dumps({'event': 'staging_nginx_recovery_failed',
                          'details': 'Identity, isolation, readiness or Nginx validation failed; inspect staging runbook'}), file=sys.stderr)
        sys.exit(1)
