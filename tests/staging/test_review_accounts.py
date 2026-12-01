"""No live resources: verify inventory and missing-only provisioning decisions."""
import contextlib
import importlib.util
import io
import json
from pathlib import Path
from types import SimpleNamespace
import unittest
from unittest.mock import patch

FILE = Path(__file__).resolve().parents[2] / 'scripts/codex/review-staging-accounts.py'
SPEC = importlib.util.spec_from_file_location('review_accounts', FILE)
review = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(review)


class ReviewAccountTests(unittest.TestCase):
    def status(self):
        return {'event': 'staging_admin_success', 'missing': 0,
                'accounts': [{'username': 'synthetic_' + str(i), 'present': True,
                              'active': True, 'roleMatches': True} for i in range(6)]}

    def invoke(self, status, flag=False):
        with patch.object(review.os, 'geteuid', return_value=0, create=True), \
             patch.object(review.sys, 'argv', ['review.py'] + (['--provision-missing'] if flag else [])), \
             patch.object(review.recovery, 'target', return_value=({'Id': 'staging-only'}, '172.30.0.5')), \
             patch.object(review.recovery, 'run', return_value=json.dumps(status)) as command, \
             contextlib.redirect_stdout(io.StringIO()) as output:
            review.main()
            return command.call_args_list, json.loads(output.getvalue())

    def test_inventory_never_provisions(self):
        calls, report = self.invoke(self.status())
        self.assertEqual(len(calls), 1)
        self.assertEqual(calls[0].args[-1], 'accounts-status')
        self.assertEqual(report['missing'], 0)

    def test_existing_six_not_reset_even_when_provision_authorized(self):
        calls, _ = self.invoke(self.status(), True)
        self.assertEqual(len(calls), 1)
        self.assertNotIn('provision', calls[0].args)

    def test_missing_inventory_still_read_only_without_flag(self):
        status = self.status()
        status['missing'] = 1
        status['accounts'][0]['present'] = False
        calls, _ = self.invoke(status)
        self.assertEqual(len(calls), 1)

    def test_disabled_or_wrong_role_never_silently_repaired(self):
        for key in ('active', 'roleMatches'):
            status = self.status()
            status['accounts'][0][key] = False
            with self.assertRaises(RuntimeError):
                self.invoke(status, True)

    def test_failed_inventory_does_not_provision(self):
        with self.assertRaises(RuntimeError):
            self.invoke({'event': 'failed'}, True)


if __name__ == '__main__':
    unittest.main()
