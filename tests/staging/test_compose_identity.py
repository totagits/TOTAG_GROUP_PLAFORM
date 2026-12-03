from urllib.parse import urlunsplit
"""Identity and mount rejection tests: all Docker operations are mocked."""
import copy
import importlib.util
from pathlib import Path
from types import SimpleNamespace
import unittest
from unittest.mock import patch

FILE = Path(__file__).resolve().parents[2] / 'scripts/codex/isolate-staging.py'
SPEC = importlib.util.spec_from_file_location('codex_isolation', FILE)
controller = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(controller)


def app_fixture():
    return {
        'Id': 'a' * 64, 'Name': '/codex-app-' + controller.APP + '-generated-1',
        'State': {'Running': True, 'Pid': 123},
        'Config': {
            'User': 'node',
            'Env': ['APP_ENV=codex-staging', 'PUBLIC_BASE_URL=' + controller.ORIGIN,
                    'DATABASE_URL=' + urlunsplit(('postgresql', 'codex_staging_app:synthetic' + '@' + controller.DATABASE, '/totag_codex_staging', '', ''))],
            'Labels': {
                'totag.codex.isolation-required': '1',
                'totag.codex.application': controller.APP,
                'totag.codex.environment': 'codex-staging',
                'totag.codex.scope': 'staging',
                'com.docker.compose.project': controller.APP,
                'com.docker.compose.service': 'codex-app',
                'coolify.managed': 'true', 'coolify.type': 'application',
                'coolify.applicationUuid': controller.APP,
            },
        },
        'HostConfig': {'Privileged': False, 'NetworkMode': 'coolify'},
        'NetworkSettings': {'Ports': {'3000/tcp': None}},
        'Mounts': [{'Source': str(controller.PERMIT_DIRECTORY), 'Destination': '/app/isolation', 'RW': False}],
    }


def db_fixture():
    return {'Config': {'Env': ['POSTGRES_DB=totag_codex_staging'], 'Image': 'postgres:16-alpine'},
            'HostConfig': {'Privileged': False, 'NetworkMode': controller.NETWORK},
            'NetworkSettings': {'Ports': {'5432/tcp': None}, 'Networks': {controller.NETWORK: {}}}}


class ComposeIdentityTests(unittest.TestCase):
    def setUp(self):
        self.app = app_fixture()
        self.args = SimpleNamespace(application=controller.APP, database=controller.DATABASE,
                                    permit_directory=controller.PERMIT_DIRECTORY)

    def test_generated_container_name_uses_bound_labels(self):
        self.assertTrue(controller.application_identity(self.app, controller.APP))
        controller.validate(self.app, db_fixture(), self.args)

    def test_each_binding_is_required(self):
        keys = ['totag.codex.application', 'totag.codex.environment', 'totag.codex.scope',
                'com.docker.compose.project', 'com.docker.compose.service',
                'coolify.managed', 'coolify.type', 'coolify.applicationUuid']
        for key in keys:
            for mutation in ('missing', 'wrong'):
                with self.subTest(key=key, mutation=mutation):
                    app = copy.deepcopy(self.app)
                    if mutation == 'missing':
                        del app['Config']['Labels'][key]
                    else:
                        app['Config']['Labels'][key] = 'another-resource'
                    self.assertFalse(controller.application_identity(app, controller.APP))

    def test_compose_metadata_cannot_fall_back_to_legacy_name(self):
        self.app['Name'] = '/' + controller.APP + '-looks-legitimate'
        self.app['Config']['Labels']['com.docker.compose.project'] = 'production'
        self.assertFalse(controller.application_identity(self.app, controller.APP))

    def test_legacy_dockerfile_name_still_supported(self):
        self.app['Name'] = '/' + controller.APP + '-20261130'
        self.app['Config']['Labels'] = {'totag.codex.isolation-required': '1'}
        self.assertTrue(controller.application_identity(self.app, controller.APP))

    def test_readwrite_mount_cannot_pass(self):
        self.app['Mounts'][0]['RW'] = True
        with self.assertRaisesRegex(RuntimeError, 'read-only'):
            controller.validate(self.app, db_fixture(), self.args)

    def test_wrong_mount_source_or_multiple_mounts_refused(self):
        for change in ('path', 'duplicate'):
            with self.subTest(change=change):
                app = copy.deepcopy(self.app)
                if change == 'path':
                    app['Mounts'][0]['Source'] = '/another-application/isolation'
                else:
                    app['Mounts'].append(copy.deepcopy(app['Mounts'][0]))
                with self.assertRaisesRegex(RuntimeError, 'read-only'):
                    controller.validate(app, db_fixture(), self.args)

    def test_published_port_or_owner_dsn_refused(self):
        self.app['NetworkSettings']['Ports']['3000/tcp'] = [{'HostPort': '3000'}]
        with self.assertRaisesRegex(RuntimeError, 'Published'):
            controller.validate(self.app, db_fixture(), self.args)
        self.app = app_fixture()
        self.app['Config']['Env'][-1] = self.app['Config']['Env'][-1].replace('codex_staging_app:', 'postgres:')
        with self.assertRaisesRegex(RuntimeError, 'restricted|Restricted'):
            controller.validate(self.app, db_fixture(), self.args)

    def test_selection_finds_generated_name_without_inspecting_others(self):
        calls = []
        def fake_run(*args, **kwargs):
            calls.append(args)
            text = 'b' * 64 + ' production-app\n' if '--format' in args else self.app['Id'] + '\n'
            return SimpleNamespace(stdout=text, returncode=0)
        with patch.object(controller, 'run', side_effect=fake_run), patch.object(controller, 'inspect', return_value=self.app) as inspected:
            self.assertEqual(controller.app_resource(controller.APP, 0)['Id'], self.app['Id'])
            inspected.assert_called_once_with(self.app['Id'])
        self.assertTrue(all(args[:2] == ('docker', 'ps') for args in calls))

    def test_multiple_claimants_refused_before_mutation(self):
        second = copy.deepcopy(self.app)
        second['Id'] = 'c' * 64
        def fake_run(*args, **kwargs):
            return SimpleNamespace(stdout='' if '--format' in args else self.app['Id'] + '\n' + second['Id'] + '\n')
        with patch.object(controller, 'run', side_effect=fake_run), patch.object(controller, 'inspect', side_effect=lambda key: self.app if key == self.app['Id'] else second):
            with self.assertRaisesRegex(RuntimeError, 'Multiple'):
                controller.app_resource(controller.APP, 0)

    def test_invalid_claimant_aborts_selection(self):
        self.app['Config']['Labels']['com.docker.compose.project'] = 'another-project'
        with patch.object(controller, 'run', return_value=SimpleNamespace(stdout=self.app['Id'] + '\n')), patch.object(controller, 'inspect', return_value=self.app):
            with self.assertRaisesRegex(RuntimeError, 'identity labels mismatch'):
                controller.app_resource(controller.APP, 0)


if __name__ == '__main__':
    unittest.main()
