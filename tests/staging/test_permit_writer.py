"""Actual Linux ownership/umask and UID1000 regression. Run as root in disposable CI."""
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

FILE = Path(__file__).resolve().parents[2] / 'scripts/codex/isolate-staging.py'
SPEC = importlib.util.spec_from_file_location('permit_controller', FILE)
controller = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(controller)


@unittest.skipUnless(os.name == 'posix' and getattr(os, 'geteuid', lambda: -1)() == 0, 'Linux root fixture required')
class PermitWriterTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory(prefix='codex-root-permit-')
        self.root = Path(self.temporary.name)
        self.root.chmod(0o755)
        self.directory = self.root / 'isolation'

    def tearDown(self):
        self.temporary.cleanup()

    def as_node(self, script):
        def drop():
            os.setgroups([])
            os.setgid(1000)
            os.setuid(1000)
        return subprocess.run([sys.executable, '-c', script, str(self.directory / 'permit.json')],
                              preexec_fn=drop, capture_output=True, text=True, timeout=5)

    def test_existing0600_replaced_readably_even_under_service0077_umask(self):
        self.directory.mkdir(mode=0o700)
        file = self.directory / 'permit.json'
        file.write_text('{}')
        file.chmod(0o600)
        self.assertNotEqual(self.as_node('import pathlib,sys;pathlib.Path(sys.argv[1]).read_text()').returncode, 0)
        old_inode = file.stat().st_ino
        old_umask = os.umask(0o077)
        try:
            controller.write_permit(self.directory, {'generation': 'synthetic'})
        finally:
            os.umask(old_umask)
        self.assertEqual((file.stat().st_uid, file.stat().st_gid, file.stat().st_mode & 0o777), (0, 0, 0o644))
        self.assertEqual(self.directory.stat().st_mode & 0o777, 0o755)
        self.assertNotEqual(file.stat().st_ino, old_inode)
        self.assertEqual(self.as_node('import pathlib,sys;pathlib.Path(sys.argv[1]).read_text()').returncode, 0)
        for operation in ["p.write_text('forged')", 'p.unlink()', "p.rename(p.with_name('forged'))"]:
            self.assertNotEqual(self.as_node('import pathlib,sys;p=pathlib.Path(sys.argv[1]);' + operation).returncode, 0)

    def test_fresh_file_permissions_do_not_depend_on_umask(self):
        for mask in (0o077, 0o027, 0o022):
            old = os.umask(mask)
            try:
                controller.write_permit(self.directory, {'mask': mask})
            finally:
                os.umask(old)
            self.assertEqual((self.directory / 'permit.json').stat().st_mode & 0o777, 0o644)

    def test_legacy_temporary_hardlink_is_never_truncated(self):
        self.directory.mkdir(mode=0o755)
        protected = self.root / 'sentinel'
        protected.write_text('unchanged')
        os.link(protected, self.directory / 'permit.new')
        controller.write_permit(self.directory, {'fresh': True})
        self.assertEqual(protected.read_text(), 'unchanged')
        self.assertEqual(json.loads((self.directory / 'permit.json').read_text()), {'fresh': True})

    def test_symlink_directory_is_refused(self):
        real = self.root / 'other'
        real.mkdir()
        self.directory.symlink_to(real, target_is_directory=True)
        with self.assertRaises(RuntimeError):
            controller.write_permit(self.directory, {})
        self.assertFalse((real / 'permit.json').exists())


if __name__ == '__main__':
    unittest.main()
