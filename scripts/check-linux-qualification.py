#!/usr/bin/env python3
"""Fast host precondition tests; these do not qualify a native payload."""
import importlib.util
import copy
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location('qualification', Path(__file__).with_name('qualify-linux.py'))
qualification = importlib.util.module_from_spec(spec)
spec.loader.exec_module(qualification)


class Preconditions(unittest.TestCase):
    def invoke(self):
        with patch.object(sys, 'argv', ['qualify-linux.py', '--candidate', '/unused/candidate', '--output', '/unused/output']):
            qualification.main()

    def test_non_linux_refused_before_processes(self):
        with patch.object(qualification.platform, 'system', return_value='Darwin'), patch.object(qualification, 'run') as run:
            with self.assertRaisesRegex(AssertionError, 'native x86_64 Linux'):
                self.invoke()
            run.assert_not_called()

    def test_arm_linux_refused_before_processes(self):
        with patch.object(qualification.platform, 'system', return_value='Linux'), patch.object(qualification.platform, 'machine', return_value='aarch64'), patch.object(qualification, 'run') as run:
            with self.assertRaisesRegex(AssertionError, 'native x86_64 Linux'):
                self.invoke()
            run.assert_not_called()

    def test_dirty_source_refused_before_output_or_docker(self):
        with patch.object(qualification.platform, 'system', return_value='Linux'), patch.object(qualification.platform, 'machine', return_value='x86_64'), patch.dict(qualification.os.environ, {'RUNNER_ARCH': 'X64'}), patch.object(qualification, 'run', return_value=' M tracked-file\n') as run:
            with self.assertRaisesRegex(AssertionError, 'clean committed source'):
                self.invoke()
            self.assertEqual(run.call_count, 1)
            self.assertEqual(run.call_args.args[-2:], ('status', '--porcelain'))


class ProfileReceipts(unittest.TestCase):
    def receipts(self):
        positive = {key: True for key in ['reproducible', 'valid_proof_verified',
                    'invalid_statement_rejected', 'corrupt_proof_rejected']}
        profiles = [{'profile': profile, 'qualification': dict(positive)}
                    for profile in ['zkir3', 'zkir31']]
        receipt = {'profiles': profiles, 'recovery': {'executed': True},
                   'source_commit': 'a'*40, 'candidate_sha256': 'b'*64,
                   'target': 'x86_64-unknown-linux-gnu'}
        https = {'source_commit': 'a'*40, 'candidate_sha256': 'b'*64,
                 'rows': [{**row, 'fresh_params_directory': True} for row in copy.deepcopy(profiles)]}
        return receipt, https

    def test_exact_current_profiles_required_in_both_real_campaign_receipts(self):
        receipt, https = self.receipts()
        qualification.validate_consumer_receipts(receipt, https, 'a'*40)
        for field in ['profiles', 'rows']:
            for names in [['zkir3'], ['zkir3', 'zkir3'], ['zkir3', 'ledger8'], ['zkir3', 'zkir31', 'ledger8']]:
                left, right = self.receipts()
                rows = left['profiles'] if field == 'profiles' else right['rows']
                sample = copy.deepcopy(rows[0])
                rows[:] = [{**copy.deepcopy(sample), 'profile': name} for name in names]
                with self.subTest(field=field, names=names), self.assertRaises(AssertionError):
                    qualification.validate_consumer_receipts(left, right, 'a'*40)

    def test_proof_controls_recovery_freshness_and_candidate_binding_still_required(self):
        for field in ['profiles', 'rows']:
            for control in ['reproducible', 'valid_proof_verified', 'invalid_statement_rejected', 'corrupt_proof_rejected']:
                left, right = self.receipts()
                (left['profiles'] if field == 'profiles' else right['rows'])[0]['qualification'][control] = False
                with self.subTest(field=field, control=control), self.assertRaises(AssertionError):
                    qualification.validate_consumer_receipts(left, right, 'a'*40)
        for mutate in [lambda left, right: left.update(recovery=None),
                       lambda left, right: right.update(source_commit='c'*40),
                       lambda left, right: right.update(candidate_sha256='c'*64),
                       lambda left, right: right['rows'][0].update(fresh_params_directory=False)]:
            left, right = self.receipts()
            mutate(left, right)
            with self.assertRaises(AssertionError):
                qualification.validate_consumer_receipts(left, right, 'a'*40)


if __name__ == '__main__':
    unittest.main()
