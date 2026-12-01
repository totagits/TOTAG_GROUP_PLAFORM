"""Inventory synthetic accounts; optionally provision only missing ones and escrow privately.

Never emits credentials, resets passwords, changes roles or initializes the database.
Existing credentials remain in their existing private escrow; hashes cannot be recovered.
"""
import argparse
import importlib.util
import json
import os
from pathlib import Path
import sys
import uuid

spec = importlib.util.spec_from_file_location('nginx_recovery', Path(__file__).with_name('refresh-staging-nginx.py'))
recovery = importlib.util.module_from_spec(spec)
spec.loader.exec_module(recovery)
ESCROW = recovery.ROOT / 'review-credentials'


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--provision-missing', action='store_true')
    args = parser.parse_args()
    if os.geteuid() != 0:
        raise RuntimeError('Host administrator required')
    app, _ = recovery.target()
    result = json.loads(recovery.run('docker', 'exec', app['Id'], 'node', 'staging/admin.mjs', 'accounts-status'))
    if result.get('event') != 'staging_admin_success' or len(result.get('accounts', [])) != 6:
        raise RuntimeError('Account inventory unavailable')
    if any(a['present'] and (not a['active'] or not a['roleMatches']) for a in result['accounts']):
        raise RuntimeError('Existing disabled or mismatched role requires review; no changes made')
    if args.provision_missing and result['missing']:
        ESCROW.mkdir(mode=0o700, exist_ok=True)
        # Validate directory and all ancestors; secure_path requires a regular file.
        for item in (ESCROW, *ESCROW.parents):
            stat = item.stat()
            if item.is_symlink() or stat.st_uid != 0 or stat.st_mode & 0o022:
                raise RuntimeError('Private root-owned escrow required')
        os.chmod(ESCROW, 0o700)
        name = 'review-' + uuid.uuid4().hex + '.json'
        inside = '/app/run/' + name
        output = ESCROW / name
        provisioned = json.loads(recovery.run('docker', 'exec', app['Id'], 'node', 'staging/admin.mjs', 'provision', inside))
        if provisioned.get('event') != 'staging_admin_success':
            raise RuntimeError('Provisioning failed')
        # Reserve the destination privately before Docker copies into it.
        fd = os.open(output, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600)
        os.close(fd)
        recovery.run('docker', 'cp', app['Id'] + ':' + inside, str(output))
        os.chown(output, 0, 0)
        os.chmod(output, 0o600)
        with output.open('rb') as stream:
            os.fsync(stream.fileno())
        # Keep the container copy as a recovery copy until private transfer is confirmed.
        result['created'] = provisioned['created']
        result['privateCredentialFile'] = str(output)
        result['accounts'] = json.loads(recovery.run('docker', 'exec', app['Id'], 'node', 'staging/admin.mjs', 'accounts-status'))['accounts']
        result['missing'] = sum(not a['present'] for a in result['accounts'])
    result['credentialDelivery'] = 'Private authenticated SFTP/SCP; never paste file contents into logs or chat'
    print(json.dumps(result))


if __name__ == '__main__':
    try:
        main()
    except Exception:
        print(json.dumps({'event': 'staging_account_review_failed',
                          'details': 'Inventory, provisioning or private export failed; retain existing private files, never reset credentials'}), file=sys.stderr)
        sys.exit(1)
