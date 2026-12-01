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
import hashlib
import http.client
import re
import socket
import stat
from types import SimpleNamespace

ROOT = Path('/opt/totag-codex-staging')
UPSTREAM = ROOT / 'nginx/upstream.conf'
CLOSED = 'server unix:/opt/totag-codex-staging/nginx/unavailable.sock; # Codex staging unavailable\n'
CI_MODE = False
PHASE = 'identity'
spec = importlib.util.spec_from_file_location('codex_isolation', Path(__file__).with_name('isolate-staging.py'))
isolation = importlib.util.module_from_spec(spec)
spec.loader.exec_module(isolation)


def run(*args):
    result = subprocess.run(args, capture_output=True, text=True, timeout=40)
    if result.returncode:
        raise RuntimeError('Staging recovery command failed: ' + args[0])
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


def atomic_write(path, content, mode=0o644):
    temporary = path.with_name(path.name + '.' + uuid.uuid4().hex + '.new')
    fd = os.open(temporary, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o644)
    try:
        with os.fdopen(fd, 'w') as stream:
            stream.write(content)
            os.fchown(stream.fileno(), 0, 0)
            os.fchmod(stream.fileno(), mode)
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
        previous_workers = nginx_workers()
        run('systemctl', 'reload', 'nginx')
        for attempt in range(50):
            if nginx_workers() - previous_workers:
                break
            if attempt == 49:
                raise RuntimeError('Nginx did not start a new worker generation')
            time.sleep(0.1)
    except Exception:
        atomic_write(UPSTREAM, previous)
        # A successful reload followed by an ambiguous command result also needs rollback.
        run('nginx', '-t')
        run('systemctl', 'reload', 'nginx')
        raise
    return True


def nginx_workers():
    pid = int(run('systemctl', 'show', '--property=MainPID', '--value', 'nginx').strip())
    if pid <= 1:
        raise RuntimeError('Running Nginx master required')
    workers = set()
    for child in Path(f'/proc/{pid}/task/{pid}/children').read_text().split():
        try:
            if b'worker process' in Path(f'/proc/{child}/cmdline').read_bytes():
                workers.add((int(child), Path(f'/proc/{child}/stat').read_text().split()[21]))
        except FileNotFoundError:
            pass
    if not workers:
        raise RuntimeError('Running Nginx workers required')
    return workers


def nginx_identity_for():
    import grp
    import pwd
    dump = run('nginx', '-T')
    match = re.search(r'^\s*user\s+([A-Za-z0-9_-]+)(?:\s+([A-Za-z0-9_-]+))?\s*;', dump, re.MULTILINE)
    if not match:
        raise RuntimeError('Explicit nonroot Nginx worker identity required')
    if match[1] == 'root':
        raise RuntimeError('Nonroot Nginx workers required')
    return match[1], match[2] or grp.getgrgid(pwd.getpwnam(match[1]).pw_gid).gr_name


def nginx_group_for():
    return nginx_identity_for()[1]


def target():
    app = isolation.app_resource(isolation.APP, 0)
    db = isolation.inspect(isolation.DATABASE)
    isolation.validate(app, db, SimpleNamespace(application=isolation.APP, database=isolation.DATABASE,
                                               permit_directory=isolation.PERMIT_DIRECTORY))
    if app['State'].get('Restarting') or app['State'].get('Paused') or not app['State']['Running']:
        raise RuntimeError('Stable running container required')
    network = json.loads(isolation.run('docker', 'network', 'inspect', isolation.NETWORK).stdout)[0]
    if not network['Internal'] or network.get('Labels', {}).get('totag.codex.scope') != 'staging':
        raise RuntimeError('Dedicated internal staging network required')
    if set(network.get('Containers', {})) != {app['Id'], db['Id']}:
        raise RuntimeError('Private network must contain exactly the staging app and database')
    address = str(ipaddress.IPv4Address(app['NetworkSettings']['Networks'][isolation.NETWORK]['IPAddress']))
    return app, address


def snapshot(app):
    state = app['State']
    return (app['Id'], state['Pid'], state.get('StartedAt'), app.get('RestartCount', 0))


def permit_for(app):
    filename = isolation.PERMIT_DIRECTORY / 'permit.json'
    secure_path(filename)
    info = filename.stat()
    if stat.S_IMODE(info.st_mode) != 0o644 or info.st_gid != 0:
        raise RuntimeError('Permit must be root:root0644')
    permit = json.loads(filename.read_text())
    namespace = os.readlink('/proc/' + str(app['State']['Pid']) + '/ns/net')
    boot = Path('/proc/sys/kernel/random/boot_id').read_text().strip()
    generation = hashlib.sha256((app['Id'] + namespace + boot).encode()).hexdigest()
    if (permit.get('version'), permit.get('policy'), permit.get('containerId'), permit.get('namespace'),
        permit.get('bootId'), permit.get('generation')) != (1, 'database-only', app['Id'], namespace, boot, generation):
        raise RuntimeError('Current namespace permit required')
    return permit


def relay_socket(instance):
    if not re.fullmatch('[a-f0-9]{32}', instance):
        raise RuntimeError('Invalid relay instance')
    return ROOT / 'nginx' / ('relay-' + instance + '.sock')


def start_relay(app, permit, nginx_group):
    instance = permit['generation'][:32]
    state = {'snapshot': snapshot(app), 'generation': permit['generation'], 'nginxGroup': nginx_group, 'ci': CI_MODE}
    atomic_write(ROOT / 'nginx' / ('relay-' + instance + '.json'), json.dumps(state), mode=0o600)
    run('systemctl', 'start', 'totag-codex-relay@' + instance + '.service')
    filename = relay_socket(instance)
    if filename.exists() and stat.S_ISSOCK(filename.lstat().st_mode) and filename.lstat().st_uid == 0:
        import grp
        os.chown(filename, 0, grp.getgrnam(nginx_group).gr_gid)
    return instance


def probe_socket(instance, generation):
    # HTTP through the exact namespace-pinned Unix listener selected for Nginx.
    filename = relay_socket(instance)
    info = filename.lstat()
    if not stat.S_ISSOCK(info.st_mode) or info.st_uid != 0 or stat.S_IMODE(info.st_mode) != 0o660:
        raise RuntimeError('Private administrator-owned relay socket required')
    with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as client:
        client.settimeout(4)
        client.connect(str(filename))
        client.sendall(b'GET /health/ready HTTP/1.1\r\nHost: totag-codex-staging.totaggroup.com\r\nConnection: close\r\n\r\n')
        reply = http.client.HTTPResponse(client)
        reply.begin()
        if reply.status != 200 or reply.getheader('X-Codex-Isolation-Generation') != generation or json.loads(reply.read(4096)) != {'status': 'ready'}:
            raise RuntimeError('Current application readiness through relay required')


def probe_relay(instance, generation):
    # Probe with the actual Nginx worker's UID/GID, not privileged root access.
    import grp
    import pwd
    user, group = nginx_identity_for()
    run('setpriv', '--reuid=' + str(pwd.getpwnam(user).pw_uid), '--regid=' + str(grp.getgrnam(group).gr_gid),
        '--clear-groups', '--', sys.executable, str(Path(__file__).with_name('staging-relay.py')),
        '--probe', '--instance', instance, '--generation', generation)


def config_blocks(source, kind):
    # Balanced blocks; quoted strings and comments cannot terminate a block.
    for match in re.finditer(r'\b' + re.escape(kind) + r'\s*\{', source):
        index = match.end()
        level, quote, comment, escaped = 1, None, False, False
        while index < len(source) and level:
            char = source[index]
            if comment:
                if char == '\n':
                    comment = False
            elif escaped:
                escaped = False
            elif char == '\\':
                escaped = True
            elif quote:
                if char == quote:
                    quote = None
            elif char in ('"', "'"):
                quote = char
            elif char == '#':
                comment = True
            elif char == '{':
                level += 1
            elif char == '}':
                level -= 1
            index += 1
        if not level:
            yield source[match.end():index - 1]


def verify_nginx_route(content):
    dump = run('nginx', '-T')  # Never print the shared configuration.
    upstreams = list(config_blocks(dump, 'upstream totag_codex_staging'))
    if len(upstreams) != 1 or not re.search(r'include\s+' + re.escape(str(UPSTREAM)) + r'\s*;', upstreams[0]):
        raise RuntimeError('Staging upstream include binding required')
    if UPSTREAM.read_text() != content or content.strip() not in dump:
        raise RuntimeError('Staging upstream configuration mismatch')
    servers = [s for s in config_blocks(dump, 'server') if re.search(r'server_name\s+totag-codex-staging\.totaggroup\.com\s*;', s)
               and re.search(r'listen\s+[^;]*\bssl\s*;', s)]
    location = str(ROOT / 'source/scripts/codex/nginx/staging-location.conf')
    if len(servers) != 1 or not (re.search(r'proxy_pass\s+http://totag_codex_staging\s*;', servers[0])
                                or re.search(r'include\s+' + re.escape(location) + r'\s*;', servers[0])):
        raise RuntimeError('Existing staging HTTPS virtual host binding required')
    if not re.search(r'auth_basic\s+(?!off\s*;)[^;]+;', servers[0]) or not re.search(r'auth_basic_user_file\s+[^;]+;', servers[0]):
        raise RuntimeError('Existing staging Basic gate required')
    run('systemctl', 'is-active', '--quiet', 'nginx')


def cleanup_relays(current):
    for filename in (ROOT / 'nginx').glob('relay-*.json'):
        instance = filename.stem.removeprefix('relay-')
        if instance == current or not re.fullmatch('[a-f0-9]{32}', instance):
            continue
        secure_path(filename)
        run('systemctl', 'stop', 'totag-codex-relay@' + instance + '.service')
        relay_socket(instance).unlink(missing_ok=True)
        filename.unlink()


def recover(apply=False, nginx_group=None):
    global PHASE
    PHASE = 'identity'
    app, address = target()
    if not apply:
        return {'event': 'staging_nginx_audit', 'application': isolation.APP,
                'container': app['Id'], 'privateAddress': address, 'changed': False}
    controller = Path(__file__).with_name('isolate-staging.py')
    secure_path(controller)
    PHASE = 'apply-isolation'
    applied = json.loads(run(sys.executable, str(controller), '--apply', *(['--ci'] if CI_MODE else [])))
    if not applied.get('applied') or applied.get('container') != app['Id']:
        raise RuntimeError('Isolation was not applied to selected container')
    PHASE = 'permit'
    permit = permit_for(app)
    if applied.get('generation') != permit['generation']:
        raise RuntimeError('Applied isolation generation mismatch')
    # Do not publish an unprotected/unready namespace. Re-identify after isolation and readiness.
    PHASE = 'nonroot-readiness'
    deadline = time.monotonic() + 60
    while True:
        try:
            script = "import{checkIsolation}from'./staging/isolation.mjs';if(process.getuid()!==1000||process.getgid()!==1000)process.exit(1);const p=await checkIsolation();const r=await fetch('http://127.0.0.1:3000/health/ready',{signal:AbortSignal.timeout(3000)});if(r.status!==200||r.headers.get('x-codex-isolation-generation')!==p.generation||(await r.json()).status!=='ready')process.exit(1);console.log(JSON.stringify({generation:p.generation}));"
            result = json.loads(run('docker', 'exec', '--user', '1000:1000', app['Id'], 'node', '--input-type=module', '-e', script))
            if result == {'generation': permit['generation']}:
                break
        except Exception:
            pass
        if time.monotonic() >= deadline:
            raise RuntimeError('Staging readiness failed')
        time.sleep(1)
    current, current_address = target()
    if snapshot(current) != snapshot(app) or current_address != address:
        raise RuntimeError('Container changed during recovery')
    PHASE = 'start-relay'
    instance = start_relay(app, permit, nginx_group or nginx_group_for())
    relay_deadline = time.monotonic() + 12
    while True:
        try:
            probe_relay(instance, permit['generation'])
            break
        except Exception:
            if time.monotonic() >= relay_deadline:
                raise RuntimeError('Namespace relay readiness failed')
            time.sleep(0.2)
    content = 'server unix:' + str(relay_socket(instance)) + '; # Codex staging only\n'
    PHASE = 'nginx-route'
    changed = switch(content)
    verify_nginx_route(content)
    # Success is a post-routing observation, not an earlier healthy-container result.
    PHASE = 'post-route-readiness'
    time.sleep(1)
    probe_relay(instance, permit['generation'])
    current, _ = target()
    if snapshot(current) != snapshot(app) or permit_for(current)['generation'] != permit['generation']:
        raise RuntimeError('Container restarted or isolation changed after routing')
    PHASE = 'cleanup'
    cleanup_relays(instance)
    return {'event': 'staging_nginx_recovered', 'application': isolation.APP,
            'container': app['Id'], 'snapshot': snapshot(current), 'generation': permit['generation'],
            'changed': changed, 'ready': True, 'routing': 'namespace-pinned-unix', 'nginxConfigVerified': True}


def main():
    import fcntl
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--apply', action='store_true')
    parser.add_argument('--ci', action='store_true')
    parser.add_argument('--nginx-group')
    args = parser.parse_args()
    if args.ci:
        if os.environ.get('GITHUB_ACTIONS') != 'true':
            raise RuntimeError('Disposable runner required')
        global CI_MODE
        CI_MODE = True
        isolation.DATABASE = 'codex-readiness-db'
    if os.geteuid() != 0:
        raise RuntimeError('Host administrator required')
    secure_path(UPSTREAM)
    if not args.apply:
        print(json.dumps(recover(False)))
        return
    fd = os.open(ROOT / 'nginx/recovery.lock', os.O_CREAT | os.O_RDWR | os.O_NOFOLLOW, 0o600)
    with os.fdopen(fd, 'w') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        receipt = ROOT / 'nginx/recovery.json'
        receipt.unlink(missing_ok=True)
        try:
            report = recover(args.apply, args.nginx_group)
            report['invocationId'] = os.environ.get('INVOCATION_ID')
            report['verifiedAtUnixNs'] = time.time_ns()
            atomic_write(receipt, json.dumps(report), mode=0o600)
            print(json.dumps(report))
        except Exception:
            if args.apply:
                # An absent, replaced or unready app must not leave a recycled upstream address.
                switch(CLOSED)
            raise


if __name__ == '__main__':
    try:
        main()
    except Exception as error:
        print(json.dumps({'event': 'staging_nginx_recovery_failed',
                          'phase': PHASE, 'reason': str(error) if isinstance(error, RuntimeError) else type(error).__name__,
                          'details': 'Identity, isolation, readiness or Nginx validation failed; inspect staging runbook'}), file=sys.stderr)
        sys.exit(1)
