"""Private Unix listener pinned to one validated container network namespace.

Bind the host socket before setns, then permanently drop to UID/GID1000.
Only loopback3000 is reachable through this relay. Docker IP reuse cannot redirect it.
"""
import argparse
import ctypes
import grp
import importlib.util
import json
import os
from pathlib import Path
import re
import selectors
import socket
import socketserver
import stat
import sys

spec = importlib.util.spec_from_file_location('recovery', Path(__file__).with_name('refresh-staging-nginx.py'))
recovery = importlib.util.module_from_spec(spec)
spec.loader.exec_module(recovery)


class Forward(socketserver.BaseRequestHandler):
    def handle(self):
        try:
            with socket.create_connection(('127.0.0.1', 3000), timeout=3) as upstream, selectors.DefaultSelector() as selector:
                self.request.settimeout(15)
                upstream.settimeout(15)
                selector.register(self.request, selectors.EVENT_READ, upstream)
                selector.register(upstream, selectors.EVENT_READ, self.request)
                while True:
                    events = selector.select(15)
                    if not events:
                        return
                    for key, _ in events:
                        data = key.fileobj.recv(65536)
                        if not data:
                            return
                        key.data.sendall(data)
        except (OSError, TimeoutError):
            return


class Server(socketserver.ThreadingMixIn, socketserver.UnixStreamServer):
    daemon_threads = True
    request_queue_size = 64


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--instance', required=True)
    parser.add_argument('--probe', action='store_true')
    parser.add_argument('--generation')
    args = parser.parse_args()
    if args.probe:
        if os.geteuid() == 0 or not re.fullmatch('[a-f0-9]{64}', args.generation or ''):
            raise RuntimeError('Nonroot Nginx worker probe required')
        recovery.probe_socket(args.instance, args.generation)
        return
    if os.geteuid() != 0 or not re.fullmatch('[a-f0-9]{32}', args.instance):
        raise RuntimeError('Root-owned staging relay instance required')
    state_file = recovery.ROOT / 'nginx' / ('relay-' + args.instance + '.json')
    recovery.secure_path(state_file)
    state = json.loads(state_file.read_text())
    if state.get('ci'):
        if os.environ.get('GITHUB_ACTIONS') != 'true':
            raise RuntimeError('Disposable runner required')
        recovery.CI_MODE = True
        recovery.isolation.DATABASE = 'codex-readiness-db'
    app, _ = recovery.target()
    if recovery.snapshot(app) != tuple(state['snapshot']):
        raise RuntimeError('Relay container identity changed')
    permit = recovery.permit_for(app)
    if permit['generation'] != state['generation'] or permit['generation'][:32] != args.instance:
        raise RuntimeError('Relay generation mismatch')
    namespace_fd = os.open('/proc/' + str(app['State']['Pid']) + '/ns/net', os.O_RDONLY)
    try:
        if os.readlink('/proc/self/fd/' + str(namespace_fd)) != permit['namespace']:
            raise RuntimeError('Relay namespace mismatch')
        current, _ = recovery.target()
        if recovery.snapshot(current) != tuple(state['snapshot']):
            raise RuntimeError('Relay container replaced before namespace entry')
        filename = recovery.relay_socket(args.instance)
        if filename.exists():
            info = filename.lstat()
            if info.st_uid != 0 or not stat.S_ISSOCK(info.st_mode):
                raise RuntimeError('Unmanaged relay socket refused')
            filename.unlink()
        server = Server(str(filename), Forward)
        os.chown(filename, 0, grp.getgrnam(state['nginxGroup']).gr_gid)
        os.chmod(filename, 0o660)
        libc = ctypes.CDLL(None, use_errno=True)
        if libc.setns(namespace_fd, 0x40000000) != 0:
            raise RuntimeError('Network namespace entry failed')
        if os.readlink('/proc/self/ns/net') != permit['namespace']:
            raise RuntimeError('Network namespace entry mismatch')
    finally:
        os.close(namespace_fd)
    os.setgroups([])
    os.setgid(1000)
    os.setuid(1000)
    if os.getuid() != 1000 or os.getgid() != 1000:
        raise RuntimeError('Nonroot relay required')
    server.serve_forever(poll_interval=0.5)


if __name__ == '__main__':
    try:
        main()
    except Exception:
        print(json.dumps({'event': 'staging_relay_failed', 'details': 'Private socket, container or namespace validation failed'}), file=sys.stderr)
        sys.exit(1)
