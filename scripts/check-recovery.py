#!/usr/bin/env python3
"""Private-store real-process failure recovery; --real requires verified k4 parameters."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import time

ROOT = Path(__file__).resolve().parent.parent
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--binary', type=Path, required=True)
parser.add_argument('--real', action='store_true')
parser.add_argument('--include-zkir31', action='store_true')
parser.add_argument('--params-dir', type=Path, default=Path(os.environ.get(
    'MIDNIGHT_PP', str(Path.home() / '.cache/midnight/zk-params'))))
args = parser.parse_args()
binary = args.binary.resolve()


def invoke(command, success=True, cwd=None, env=None):
    result = subprocess.run(list(map(str, command)), capture_output=True, text=True, timeout=120, cwd=cwd, env=env)
    assert (result.returncode == 0) == success, (result.returncode, result.stdout, result.stderr)
    value = json.loads(result.stdout)
    if not success: value['_stderr'] = result.stderr
    return value


def cli(store, *command, success=True):
    return invoke([binary, '--cache-dir', store, *command], success)


def accounting_fault(store, enabled, table="requests"):
    with sqlite3.connect(store / 'index.sqlite3') as db:
        if enabled:
            db.execute(f"CREATE TRIGGER fail_metrics BEFORE INSERT ON {table} BEGIN "
                       "SELECT RAISE(FAIL,'injected accounting failure'); END")
        else:
            db.execute('DROP TRIGGER fail_metrics')


with tempfile.TemporaryDirectory(prefix='forge-recovery-') as directory:
    temp = Path(directory).resolve()
    store = temp / 'fast'
    registered = cli(store, 'import', ROOT / 'fixtures/assert-v3.zkir')
    bundle = registered['bundle_id']
    accounting_fault(store, True)
    error = cli(store, 'ensure', '0' * 64, success=False)['_stderr']
    assert 'bundle not registered' in error and 'injected accounting failure' in error
    assert not cli(store, 'inspect', bundle)['ready']
    accounting_fault(store, False)
    assert cli(store, 'stats')['totals']['requests'] == 0
    # After the accounting fault is removed, the primary error is still actionable.
    error = cli(store, 'ensure', '0' * 64, success=False)['_stderr']
    assert 'bundle not registered' in error and 'injected accounting failure' not in error
    assert cli(store, 'stats')['totals']['errors'] == 1

    # Protocol fixture ONLY: count proof dispatch without doing cryptography.
    # Independently repin every identity so malformed metadata is not the reason
    # for refusal; the real qualifier must compare its actual fixture/plan.
    def identity(domain,value):
        return hashlib.sha256(domain.encode()+b'\0'+json.dumps(value,separators=(',',':')).encode()).hexdigest()
    for selector,fixture in [('zkir3','assert-v3.zkir'),('zkir31','assert-v31.zkir')]:
        profile=cli(temp/('profile-'+selector),'--profile',selector,'profile')
        variable='MIDNIGHT_ZKIR_FORGE_ZKIR3_WORKER' if selector=='zkir3' else 'MIDNIGHT_ZKIR_FORGE_ZKIR31_WORKER'
        exported=temp/('mock-export-'+selector);(exported/'zkir').mkdir(parents=True)
        raw=(ROOT/'fixtures'/fixture).read_bytes();(exported/'zkir/proof.zkir').write_bytes(raw)
        marker=temp/('proof-dispatched-'+selector);mock=temp/('mock-worker-'+selector)
        response={key:value for key,value in profile.items() if key!='worker'}
        response.update(k=4,parameter_sha256='a'*64,valid_proof_verified=True,
                        invalid_statement_rejected=True,corrupt_proof_rejected=True,used_exported_artifacts=True)
        mock.write_text('#!'+sys.executable+'\nimport sys,json,pathlib\n'
            +'if "qualify-export" in sys.argv:pathlib.Path('+repr(str(marker))+').write_text("mock only")\n'
            +'sys.stdin.buffer.read()\nprint('+repr(json.dumps(response))+')\n')
        mock.chmod(0o700)
        worker={key:profile['worker'][key] for key in ('profile','source_revision','build_fingerprint','executable_sha256')}
        worker['executable_sha256']=hashlib.sha256(mock.read_bytes()).hexdigest()
        record={'schema':1,'name':'proof','format':profile['format'],'source':{'kind':'source','digest':hashlib.sha256(raw).hexdigest(),'size':len(raw)},
            'worker':worker,'k':4,'parameter_digest':'a'*64,'profile':profile['profile'],
            'ledger_revision':profile.get('ledger_revision',profile['source_revision']),
            'build_fingerprint':'b'*64,'generation_ms':None,
            'artifacts':[{'kind':kind,'digest':hashlib.sha256(kind.encode()).hexdigest(),'size':1} for kind in ('binary_ir','prover','verifier')]}
        def repin(value):
            value['bundle_id']=identity('midnight-zkir-forge/bundle/v1',[value['name'],value['format'],value['source']['digest']])
            recipe=identity('midnight-zkir-forge/derive/v1',[value['source']['digest'],value['profile'],value['ledger_revision'],value['build_fingerprint'],value['k'],value['parameter_digest'],'library-keygen/default-options/no-rng'])
            value['derivation_id']=identity('midnight-zkir-forge/derive-worker/v1',[recipe,value['worker']])
            value['artifact_set_id']=identity('midnight-zkir-forge/artifacts/v1',value['artifacts'])
            return value
        environment=dict(os.environ);environment[variable]=str(mock)
        for mutation in ('source','parameters','k','worker','export-source'):
            changed=json.loads(json.dumps(record))
            if mutation=='source':changed['source']['digest']='c'*64
            elif mutation=='parameters':changed['parameter_digest']='c'*64
            elif mutation=='k':changed['k']=5
            elif mutation=='worker':changed['worker']['build_fingerprint']='c'*64
            else:(exported/'zkir/proof.zkir').write_bytes(raw+b'\n')
            (exported/'manifest.json').write_text(json.dumps(repin(changed)))
            failure=invoke([binary,'qualify-export',exported],success=False,env=environment)
            assert failure['error']['code']=='integrity_error' and not marker.exists(),(selector,mutation,failure)
            (exported/'zkir/proof.zkir').write_bytes(raw)
        (exported/'manifest.json').write_text(json.dumps(repin(record)))
        assert invoke([binary,'qualify-export',exported],env=environment)['used_exported_artifacts']
        assert marker.read_text()=='mock only';marker.unlink()

    profiles = []
    if args.real:
        selected=[('zkir3','assert-v3.zkir')]
        if args.include_zkir31:selected.append(('zkir31','assert-v31.zkir'))
        for selector, fixture in selected:
            store = temp / selector
            bundle = cli(store, '--profile', selector, 'import', ROOT / 'fixtures' / fixture,
                         '--name', 'proof')['bundle_id']
            ensure = ['--profile', selector, '--params-dir', args.params_dir, 'ensure', bundle]
            # Missing parameters and a failed accounting write must preserve both diagnostics.
            accounting_fault(store, True)
            error = cli(store, '--params-dir', temp / 'missing-params', 'ensure', bundle,
                        success=False)['_stderr']
            assert 'injected accounting failure' in error and 'parameter' in error.lower()
            assert not cli(store, 'inspect', bundle)['ready']
            # Inject successful-generation accounting failure: metadata must roll back.
            error = cli(store, *ensure, success=False)['_stderr']
            assert 'injected accounting failure' in error
            assert not cli(store, 'inspect', bundle)['ready']
            assert cli(store, 'stats')['totals']['requests'] == 0
            accounting_fault(store, False)
            cold = cli(store, *ensure)
            assert not cold['cache']['hit']
            identity = cold['artifact_set_id']
            relative = selector + '-relative-export'
            exported = invoke([binary, '--cache-dir', store, 'export', bundle,
                               '--output', relative], cwd=temp)
            assert Path(exported['export']['base']) == temp / relative
            before = cli(store, 'stats')['totals']
            accounting_fault(store, True, 'file_requests')
            cli(store, 'resolve', bundle, success=False)
            assert cli(store, 'stats')['totals'] == before  # No partially inserted request.
            accounting_fault(store, False)
            cli(store, 'resolve', bundle)
            cli(store, 'evict', bundle)
            # An export obstacle is explicit, then correctable by its owner.
            obstacle = temp / (selector + '-output')
            obstacle.write_text('owner file; preserve me')
            cli(store, *ensure, '--output', obstacle, success=False)
            assert obstacle.read_text() == 'owner file; preserve me'
            assert not cli(store, 'inspect', bundle)['ready']
            obstacle.unlink()
            retry = cli(store, *ensure)
            assert retry['artifact_set_id'] == identity
            # Kill exactly after a new export is durable but SQLite COMMIT is reader-blocked.
            cli(store, 'evict', bundle)
            export = Path(retry['export']['base'])
            shutil.rmtree(export)  # This private fixture's owned export only.
            before = cli(store, 'stats')['totals']
            reader = sqlite3.connect(store / 'index.sqlite3')
            reader.execute('BEGIN')
            assert reader.execute('SELECT ready FROM bundles WHERE id=?', (bundle,)).fetchone() == (0,)
            process = subprocess.Popen(list(map(str, [binary, '--cache-dir', store, *ensure])),
                                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            try:
                deadline = time.monotonic() + 30
                while not (export / 'manifest.json').exists() and process.poll() is None:
                    assert time.monotonic() < deadline, 'export publication deadline'
                    time.sleep(.005)
                assert process.poll() is None and (export / 'manifest.json').is_file()
                process.kill()
                process.wait(timeout=10)
            finally:
                if process.poll() is None:
                    process.kill()
                    process.wait(timeout=10)
                reader.rollback()
                reader.close()
            assert not cli(store, 'inspect', bundle)['ready']
            assert cli(store, 'stats')['totals'] == before
            with sqlite3.connect(store / 'index.sqlite3') as db:
                assert db.execute('PRAGMA integrity_check').fetchone() == ('ok',)
            recovered = cli(store, *ensure)
            assert not recovered['cache']['hit'] and recovered['artifact_set_id'] == identity
            # Corrupt exports fail closed; explicit owner removal permits warm reconstruction.
            prover = export / 'keys/proof.prover'
            prover.write_bytes(b'corrupted copied export')
            cli(store, *ensure, success=False)
            shutil.rmtree(export)
            repaired = cli(store, *ensure)
            assert repaired['cache']['hit'] and repaired['artifact_set_id'] == identity
            # Removing an intact export is also recoverable without regenerating CAS keys.
            shutil.rmtree(export)
            rebuilt = cli(store, *ensure)
            assert rebuilt['cache']['hit'] and rebuilt['artifact_set_id'] == identity
            if selector == 'zkir3':
                proof = invoke([binary, '--params-dir', args.params_dir, 'qualify-export', export])
            else:
                variable='MIDNIGHT_ZKIR_FORGE_ZKIR31_WORKER' if selector=='zkir31' else 'MIDNIGHT_ZKIR_FORGE_ZKIR3_WORKER'
                name='midnight-zkir-forge-zkir31-worker' if selector=='zkir31' else 'midnight-zkir-forge-zkir3-worker'
                worker = Path(os.environ.get(variable,str(binary.parent/name)))
                proof = invoke([worker, '--params-dir', args.params_dir, 'qualify-export', '--output', export, '--circuit-name', 'proof'])
            assert all(proof[name] for name in (
                'valid_proof_verified', 'invalid_statement_rejected', 'corrupt_proof_rejected'))
            profiles.append({'profile': selector, 'accounting_failure_rollback': True,
                             'resolve_accounting_atomic': True, 'export_obstacle_retry': True,
                             'killed_after_export_before_commit': True, 'uncommitted_metrics_rolled_back': True,
                             'corrupt_export_owner_repair': True, 'warm_export_rebuild': True,
                             'same_output_identity': True, 'real_proof_controls': True})
    print(json.dumps({'schema': 1, 'primary_error_preserved_after_accounting_failure': True,
                      'profiles': profiles, 'scope': 'private local stores; no Compact or remote operations'}))
