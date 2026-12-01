"""Fail-closed, resource-scoped Docker network setup. Never changes host firewall rules.

Default: audit only. --apply affects only the named Codex app/database and a dedicated
internal network. Policy is installed inside the app network namespace, including
its shared proxy interface. The app refuses to listen without a read-only permit
bound to that exact namespace and host boot, so restart/reboot cannot reuse it.
"""
import argparse
import ipaddress
import json
import os
from pathlib import Path
import re
import shlex
import subprocess
import sys
import time
import hashlib
import uuid
from urllib.parse import urlparse

APP = 'jdgcokfvxgxdzfowwwelspet'
DATABASE = 'siseonjcvhosevcj6zn89gze'
NETWORK = 'totag-codex-staging-data'
ORIGIN = 'https://totag-codex-staging.totaggroup.com'
PERMIT_DIRECTORY = Path('/opt/totag-codex-staging/isolation')
COMPOSE_SERVICE = 'codex-app'


def run(*args, check=True, pass_fds=()):
    # stderr may contain Docker environment arguments; never echo it on failure.
    p = subprocess.run(args, capture_output=True, text=True, timeout=30, pass_fds=pass_fds)
    if check and p.returncode:
        detail = ': ' + p.stderr.strip()[:300] if args[0] == 'nsenter' else ''
        raise RuntimeError('Staging operation failed: ' + args[0] + detail)
    return p


def inspect(name):
    return json.loads(run('docker', 'inspect', name).stdout)[0]


def env_of(resource):
    return dict(s.split('=', 1) for s in resource['Config']['Env'] if '=' in s)


def application_identity(app, application):
    """Compose names are not identities: bind project, service and resource labels.

    Keep legacy Dockerfile-name selection only for containers without Compose
    metadata. A mislabeled Compose container must never fall back to that path.
    """
    labels = app['Config'].get('Labels') or {}
    if any(k.startswith('com.docker.compose.') for k in labels):
        expected = {
            'com.docker.compose.project': APP,
            'com.docker.compose.service': COMPOSE_SERVICE,
            'totag.codex.application': APP,
            'totag.codex.environment': 'codex-staging',
            'totag.codex.scope': 'staging',
            'coolify.applicationUuid': APP,
            'coolify.managed': 'true',
            'coolify.type': 'application',
        }
        return all(labels.get(k) == v for k, v in expected.items())
    return bool(re.fullmatch(re.escape(application) + r'(?:-[A-Za-z0-9_-]+)?', app['Name'].lstrip('/')))


def app_resource(application, wait):
    deadline = time.monotonic() + wait
    while True:
        rows = run('docker', 'ps', '--no-trunc', '--format', '{{.ID}} {{.Names}}').stdout.splitlines()
        candidates = {row.split(' ', 1)[0] for row in rows if ' ' in row
                      and re.fullmatch(re.escape(application) + r'(?:-[A-Za-z0-9_-]+)?', row.split(' ', 1)[1])}
        # Inspect only containers claiming this exact application UUID.
        claimed = run('docker', 'ps', '--no-trunc', '-q', '--filter', 'label=totag.codex.application=' + APP).stdout.splitlines()
        candidates.update(claimed)
        matching = []
        for identifier in sorted(candidates):
            app = inspect(identifier)
            if not application_identity(app, application):
                raise RuntimeError('Staging application identity labels mismatch')
            if app['State']['Running']:
                matching.append(app)
        if len(matching) > 1:
            raise RuntimeError('Multiple staging app containers; select after rollout settles')
        if matching:
            return matching[0]
        if time.monotonic() >= deadline:
            raise RuntimeError('No running Codex staging container')
        time.sleep(0.5)


def validate(app, db, args):
    if not application_identity(app, args.application):
        raise RuntimeError('Application identity mismatch')
    env = env_of(app)
    if env.get('APP_ENV') != 'codex-staging' or env.get('PUBLIC_BASE_URL') != ORIGIN:
        raise RuntimeError('Application identity mismatch')
    dsn = urlparse(env.get('DATABASE_URL', ''))
    if dsn.hostname != args.database or dsn.path != '/totag_codex_staging' or dsn.username != 'codex_staging_app':
        raise RuntimeError('Restricted staging application DSN required')
    if env_of(db).get('POSTGRES_DB') != 'totag_codex_staging':
        raise RuntimeError('Database identity mismatch')
    if not re.match(r'postgres:16(?:[.-]|$)', db['Config']['Image']):
        raise RuntimeError('PostgreSQL16 resource required')
    for resource in (app, db):
        if resource['HostConfig']['Privileged'] or resource['HostConfig']['NetworkMode'] == 'host':
            raise RuntimeError('Privileged or host networking refused')
        if any(v for v in (resource['NetworkSettings'].get('Ports') or {}).values()):
            raise RuntimeError('Published host ports refused')
    if app['Config'].get('Labels', {}).get('totag.codex.isolation-required') != '1':
        raise RuntimeError('Verified isolation-aware image required')
    if app['Config'].get('User') not in ('node', '1000', '1000:1000'):
        raise RuntimeError('Nonroot staging image required')
    if any('docker.sock' in m['Source'] for m in app['Mounts']):
        raise RuntimeError('Docker socket mount refused')
    mount = [m for m in app['Mounts'] if m['Destination'] == '/app/isolation']
    if len(mount) != 1 or mount[0]['RW'] or Path(mount[0]['Source']).resolve() != args.permit_directory.resolve():
        raise RuntimeError('Expected read-only isolation permit mount required')
    unexpected = set(db['NetworkSettings']['Networks']) - {NETWORK, 'coolify'}
    if unexpected:
        raise RuntimeError('Unexpected database networks; refusing changes')


def firewall(pid, database_address, namespace_fd):
    def rule(tool, *args, check=True):
        # The parent retains this descriptor; nsenter cannot close/reuse its own FD number.
        return run('nsenter', '--net=/proc/' + str(os.getpid()) + '/fd/' + str(namespace_fd), '--', tool, '-w', *args,
                   check=check)
    # Never enter the host namespace or any other container namespace.
    if pid <= 1 or os.readlink(f'/proc/{pid}/ns/net') == os.readlink('/proc/self/ns/net'):
        raise RuntimeError('Host network namespace refused')
    for tool in ('iptables', 'ip6tables'):
        chain = 'TCX_' + str(pid) + '_' + str(time.time_ns())[-10:]
        old_rules = [shlex.split(line) for line in rule(tool, '-S', 'OUTPUT').stdout.splitlines() if '--comment totag-codex-egress' in line]
        rule(tool, '-N', chain)
        rule(tool, '-A', chain, '-m', 'conntrack', '--ctstate', 'ESTABLISHED,RELATED', '--ctdir', 'REPLY', '-j', 'ACCEPT')
        if tool == 'iptables':
            rule(tool, '-A', chain, '-d', '127.0.0.11/32', '-j', 'ACCEPT')
            rule(tool, '-A', chain, '-d', '127.0.0.1/32', '-p', 'tcp', '--dport', '3000', '-j', 'ACCEPT')
            rule(tool, '-A', chain, '-d', database_address + '/32', '-p', 'tcp', '--dport', '5432', '-j', 'ACCEPT')
        else:
            rule(tool, '-A', chain, '-d', '::1/128', '-p', 'tcp', '--dport', '3000', '-j', 'ACCEPT')
        rule(tool, '-A', chain, '-j', 'REJECT')
        rule(tool, '-I', 'OUTPUT', '1', '-m', 'comment', '--comment', 'totag-codex-egress', '-j', chain)
        for old in old_rules:
            target = old[old.index('-j') + 1] if '-j' in old else ''
            if target.startswith('TCX_'):
                rule(tool, '-D', *old[1:])
                rule(tool, '-F', target)
                rule(tool, '-X', target)
        rule(tool, '-C', 'OUTPUT', '-m', 'comment', '--comment', 'totag-codex-egress', '-j', chain)


def write_permit(directory, permit):
    """Fresh inode, explicit root ownership/mode; independent of inherited umask or old0600 file."""
    if directory.is_symlink():
        raise RuntimeError('Symlink permit directory refused')
    directory.mkdir(parents=True, exist_ok=True, mode=0o755)
    info = directory.stat()
    if info.st_uid != 0 or info.st_mode & 0o022:
        raise RuntimeError('Root-owned non-writable permit directory required')
    os.chmod(directory, 0o755)
    temporary = directory / ('permit.' + uuid.uuid4().hex + '.new')
    fd = os.open(temporary, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600)
    try:
        with os.fdopen(fd, 'w') as stream:
            json.dump(permit, stream)
            os.fchown(stream.fileno(), 0, 0)
            os.fchmod(stream.fileno(), 0o644)
            stream.flush()
            os.fsync(stream.fileno())
        os.replace(temporary, directory / 'permit.json')
        directory_fd = os.open(directory, os.O_RDONLY | os.O_DIRECTORY)
        try:
            os.fsync(directory_fd)
        finally:
            os.close(directory_fd)
    finally:
        temporary.unlink(missing_ok=True)



def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--apply', action='store_true')
    parser.add_argument('--ci', action='store_true')
    parser.add_argument('--wait-seconds', type=int, default=0)
    parser.add_argument('--permit-directory', type=Path, default=PERMIT_DIRECTORY)
    args = parser.parse_args()
    if args.ci:
        if os.environ.get('GITHUB_ACTIONS') != 'true':
            raise RuntimeError('CI identities require a disposable GitHub runner')
        args.application, args.database = 'codex-readiness-app', 'codex-readiness-db'
    else:
        args.application, args.database = APP, DATABASE
        if args.permit_directory != PERMIT_DIRECTORY:
            raise RuntimeError('Production-host permit path override refused')
    if not 0 <= args.wait_seconds <= 600:
        raise RuntimeError('Invalid wait limit')
    app = app_resource(args.application, args.wait_seconds)
    db = inspect(args.database)
    validate(app, db, args)
    report = {'application': args.application, 'database': args.database, 'applied': False,
              'scope': 'Codex staging resources and application namespace only'}
    if not args.apply:
        print(json.dumps(report))
        return
    # Inspect existing network before mutating; do not adopt an unrelated network.
    found = run('docker', 'network', 'inspect', NETWORK, check=False)
    if found.returncode:
        run('docker', 'network', 'create', '--internal', '--label', 'totag.codex.scope=staging', NETWORK)
    network = json.loads(run('docker', 'network', 'inspect', NETWORK).stdout)[0]
    if not network['Internal'] or network.get('Labels', {}).get('totag.codex.scope') != 'staging':
        raise RuntimeError('Unmanaged or noninternal network refused')
    members = set(network.get('Containers', {}))
    if members - {app['Id'], db['Id']}:
        raise RuntimeError('Unexpected private-network members')
    for resource, alias in ((db, args.database), (app, args.application)):
        if NETWORK not in resource['NetworkSettings']['Networks']:
            run('docker', 'network', 'connect', '--alias', alias, NETWORK, resource['Id'])
    # Only disconnect the dedicated staging database, never another resource.
    if 'coolify' in db['NetworkSettings']['Networks']:
        run('docker', 'network', 'disconnect', 'coolify', db['Id'])
    db = inspect(args.database)
    address = db['NetworkSettings']['Networks'][NETWORK]['IPAddress']
    ipaddress.IPv4Address(address)
    pid = app['State']['Pid']
    namespace = os.readlink(f'/proc/{pid}/ns/net')
    fd = os.open(f'/proc/{pid}/ns/net', os.O_RDONLY)
    try:
        if os.readlink(f'/proc/self/fd/{fd}') != namespace:
            raise RuntimeError('Namespace changed before isolation')
        firewall(pid, address, fd)
    finally:
        os.close(fd)
    current = inspect(app['Id'])
    if not current['State']['Running'] or current['State']['Pid'] != pid or os.readlink(f'/proc/{pid}/ns/net') != namespace:
        raise RuntimeError('Container changed during isolation')
    directory = args.permit_directory
    for ancestor in directory.parents:
        info = ancestor.stat()
        if ancestor.is_symlink() or info.st_uid != 0 or info.st_mode & 0o022:
            raise RuntimeError('Trusted root-owned permit ancestors required')
    if directory.is_symlink():
        raise RuntimeError('Symlink permit directory refused')
    directory.mkdir(parents=True, exist_ok=True, mode=0o755)
    if not args.ci and (directory.stat().st_uid != 0 or directory.stat().st_mode & 0o022):
        raise RuntimeError('Permit directory must be administrator-owned and not writable by others')
    boot = Path('/proc/sys/kernel/random/boot_id').read_text().strip()
    generation = hashlib.sha256((app['Id'] + namespace + boot).encode()).hexdigest()
    permit = {'version': 1, 'policy': 'database-only', 'namespace': namespace,
              'bootId': boot, 'databaseAddress': address, 'containerId': app['Id'], 'generation': generation}
    write_permit(directory, permit)
    report.update(applied=True, container=app['Id'], generation=generation, databaseAddress=address, namespace=permit['namespace'],
                  ipv4Egress='database5432/dns/health/established-only', ipv6Egress='health/established-only')
    print(json.dumps(report))


if __name__ == '__main__':
    try:
        main()
    except Exception as error:
        # Docker inspection includes runtime secrets. Do not dump exception arguments.
        print(json.dumps({'event': 'staging_isolation_failed',
                          'reason': str(error) if isinstance(error, RuntimeError) else type(error).__name__,
                          'details': 'Identity, mount, network or namespace policy validation failed'}), file=sys.stderr)
        sys.exit(1)
