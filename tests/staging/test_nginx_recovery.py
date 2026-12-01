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

    def test_isolation_then_readiness_then_reidentify_then_switch(self):
        events = []
        with patch.object(recovery, 'target', side_effect=lambda: (events.append('identity') or self.app, '172.30.0.5')), \
             patch.object(recovery, 'secure_path'), \
             patch.object(recovery, 'run', side_effect=lambda *args: events.append('ready' if args[0] == 'docker' else 'isolate') or '{"status":"ready"}'), \
             patch.object(recovery, 'switch', side_effect=lambda content: events.append('switch') or True):
            self.assertTrue(recovery.recover(True)['ready'])
        self.assertEqual(events, ['identity', 'isolate', 'ready', 'identity', 'switch'])

    def test_unready_never_publishes_address(self):
        with patch.object(recovery, 'target', return_value=(self.app, '172.30.0.5')), \
             patch.object(recovery, 'secure_path'), patch.object(recovery, 'run', return_value='{}'), \
             patch.object(recovery.time, 'sleep'), patch.object(recovery, 'switch') as switch:
            with self.assertRaises(RuntimeError):
                recovery.recover(True)
            switch.assert_not_called()

    def test_replaced_container_never_publishes_address(self):
        replacement = {**self.app, 'Id': 'c' * 64}
        with patch.object(recovery, 'target', side_effect=[(self.app, '172.30.0.5'), (replacement, '172.30.0.5')]), \
             patch.object(recovery, 'secure_path'), patch.object(recovery, 'run', return_value='{"status":"ready"}'), \
             patch.object(recovery, 'switch') as switch:
            with self.assertRaises(RuntimeError):
                recovery.recover(True)
            switch.assert_not_called()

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
