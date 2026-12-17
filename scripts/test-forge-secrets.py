import importlib.util
import pathlib
import unittest

spec = importlib.util.spec_from_file_location("scanner", pathlib.Path(__file__).with_name("check-forge-secrets.py"))
scanner = importlib.util.module_from_spec(spec)
spec.loader.exec_module(scanner)


class SecretPatternTests(unittest.TestCase):
    def test_detects_value_without_returning_it(self):
        token = b"fk_" + b"a" * 12 + b"_" + b"Z" * 43
        self.assertEqual(scanner.locations(b"first\n" + token + b"\n" + token), [2, 3])

    def test_incomplete_refuses_and_appended_character_does_not_hide_secret(self):
        token = b"fk_" + b"a" * 12 + b"_" + b"Z" * 43
        self.assertEqual(scanner.locations(token[:-1]), [])
        self.assertEqual(scanner.locations(token + b"Z"), [1])


if __name__ == "__main__":
    unittest.main()
