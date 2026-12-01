"""Recovery sequencing and rollback: no Docker or host Nginx changes."""
import importlib.util
import json
from pathlib import Path
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, patch
from test_compose_identity import app_fixture, db_fixture

FILE = Path(__file__).resolve().parents[2] / 'scripts/codex/refresh-staging-nginx.py'
SPEC = importlib.util.spec_from_file_location('codex_nginx', FILE)
recovery = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(recovery)


class RecoveryTests(unittest.TestCase):
    def setUp(self):
        self.app = app_fixture()
        self.db = db_fixture()
        self.db['Id'] = 'b' * 64
        self.app['NetworkSettings']['Networks'] = {recovery.isolation.NETWORK: {'IPAddress': '172.30.0.5'}}
        self.network = {'Internal': True, 'Labels': {'totag.codex.scope': 'staging'},
                        'Containers': {self.app['Id']: {}, self.db['Id']: {}}}

    def inspect_target(self):
        with patch.object(recovery.isolation, 'app_resource', return_value=self.app), \
             patch.object(recovery.isolation, 'inspect', return_value=self.db), \
             patch.object(recovery.isolation, 'run', return_value=SimpleNamespace(stdout=json.dumps([self.network]))):
            return recovery.target()

    def test_target_requires_private_network_and_exact_two_members(self):
        self.assertEqual(self.inspect_target()[1], '172.30.0.5')
        self.network['Containers']['unrelated'] = {}
        with self.assertRaises(RuntimeError):
            self.inspect_target()

    def test_public_network_and_wrong_labels_rejected(self):
        for key, value in [('Internal', False), ('Labels', {})]:
            with self.subTest(key=key):
                old = self.network[key]
                self.network[key] = value
                with self.assertRaises(RuntimeError):
                    self.inspect_target()
                self.network[key] = old

    def test_wrong_identity_and_invalid_address_rejected(self):
        self.app['Config']['Labels']['totag.codex.application'] = 'production'
        with self.assertRaises(RuntimeError):
            self.inspect_target()
        self.app = app_fixture()
        self.app['NetworkSettings']['Networks'] = {recovery.isolation.NETWORK: {'IPAddress': 'not-an-address'}}
        with self.assertRaises(ValueError):
            self.inspect_target()

    def test_audit_does_not_apply_or_reload(self):
        with patch.object(recovery, 'target', return_value=(self.app, '172.30.0.5')), \
             patch.object(recovery, 'run') as command, patch.object(recovery, 'switch') as switch:
            self.assertFalse(recovery.recover()['changed'])
            command.assert_not_called()
            switch.assert_not_called()

    def pipeline(self, targets=None, probe_error=None):
        import contextlib
        events = []
        stack = contextlib.ExitStack()
        stack.enter_context(patch.object(recovery, 'target', side_effect=targets or (lambda: (events.append('identity') or self.app, '172.30.0.5'))))
        stack.enter_context(patch.object(recovery, 'secure_path'))
        stack.enter_context(patch.object(recovery, 'permit_for', return_value={'generation': 'a' * 64}))
        def command(*args):
            if args[0] == 'docker':
                events.append('ready')
                return json.dumps({'generation': 'a' * 64})
            events.append('isolate')
            return json.dumps({'applied': True, 'container': self.app['Id'], 'generation': 'a' * 64})
        stack.enter_context(patch.object(recovery, 'run', side_effect=command))
        stack.enter_context(patch.object(recovery, 'start_relay', side_effect=lambda *args: events.append('relay') or 'a' * 32))
        stack.enter_context(patch.object(recovery, 'probe_relay', side_effect=probe_error or (lambda *args: events.append('probe'))))
        stack.enter_context(patch.object(recovery, 'switch', side_effect=lambda *args: events.append('switch') or True))
        stack.enter_context(patch.object(recovery, 'verify_nginx_route', side_effect=lambda *args: events.append('config')))
        stack.enter_context(patch.object(recovery, 'cleanup_relays', side_effect=lambda *args: events.append('cleanup')))
        stack.enter_context(patch.object(recovery.time, 'sleep'))
        return stack, events

    def test_isolation_readiness_reidentify_then_postroute_probe_and_identity(self):
        stack, events = self.pipeline()
        with stack:
            self.assertTrue(recovery.recover(True, 'www-data')['ready'])
        self.assertEqual(events, ['identity', 'isolate', 'ready', 'identity', 'relay', 'probe', 'switch', 'config', 'probe', 'identity', 'cleanup'])

    def test_unready_never_publishes_address(self):
        stack, events = self.pipeline()
        with stack, patch.object(recovery, 'run', return_value='{}'):
            with self.assertRaises(RuntimeError):
                recovery.recover(True, 'www-data')
        self.assertNotIn('switch', events)

    def test_replaced_container_never_publishes_address(self):
        replacement = {**self.app, 'Id': 'c' * 64}
        stack, events = self.pipeline(targets=[(self.app, '172.30.0.5'), (replacement, '172.30.0.5')])
        with stack:
            with self.assertRaises(RuntimeError):
                recovery.recover(True, 'www-data')
        self.assertNotIn('switch', events)

    def test_restart_after_route_cannot_report_success(self):
        replacement = {**self.app, 'RestartCount': 2}
        stack, events = self.pipeline(targets=[(self.app, '172.30.0.5'), (self.app, '172.30.0.5'), (replacement, '172.30.0.5')])
        with stack:
            with self.assertRaises(RuntimeError):
                recovery.recover(True, 'www-data')
        self.assertNotIn('cleanup', events)

    def test_wrong_isolation_generation_cannot_report_success(self):
        stack, events = self.pipeline()
        with stack, patch.object(recovery, 'run', return_value=json.dumps({'applied': True, 'container': self.app['Id'], 'generation': 'wrong'})):
            with self.assertRaises(RuntimeError):
                recovery.recover(True, 'www-data')
        self.assertNotIn('switch', events)

    def test_unhealthy_relay_never_routes(self):
        stack, events = self.pipeline(probe_error=RuntimeError('unhealthy'))
        with stack, patch.object(recovery.time, 'monotonic', side_effect=iter(range(0, 1000, 20))):
            with self.assertRaises(RuntimeError):
                recovery.recover(True, 'www-data')
        self.assertNotIn('switch', events)

    def test_nginx_syntax_failure_restores_previous_include(self):
        upstream = Mock()
        upstream.read_text.return_value = 'old'
        with patch.object(recovery, 'UPSTREAM', upstream), patch.object(recovery, 'secure_path'), \
             patch.object(recovery, 'atomic_write') as write, \
             patch.object(recovery, 'run', side_effect=[RuntimeError('bad syntax'), '', '']):
            with self.assertRaises(RuntimeError):
                recovery.switch('new')
            self.assertEqual([c.args[1] for c in write.call_args_list], ['new', 'old'])

    def test_unchanged_include_does_not_reload_other_workers(self):
        upstream = Mock()
        upstream.read_text.return_value = 'current'
        with patch.object(recovery, 'UPSTREAM', upstream), patch.object(recovery, 'secure_path'), \
             patch.object(recovery, 'run') as command:
            self.assertFalse(recovery.switch('current'))
            command.assert_not_called()

    def test_symlink_and_writable_recovery_files_refused(self):
        item = Mock()
        item.parents = []
        item.is_symlink.return_value = True
        with self.assertRaises(RuntimeError):
            recovery.secure_path(item)
        item.is_symlink.return_value = False
        item.stat.return_value = SimpleNamespace(st_uid=0, st_mode=0o100666)
        with self.assertRaises(RuntimeError):
            recovery.secure_path(item)


if __name__ == '__main__':
    unittest.main()
