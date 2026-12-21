#!/usr/bin/env python3
"""Synthetic credential custody and actual CLI/loopback acceptance controls."""
import http.server
import json
import os
import pathlib
import stat
import subprocess
import sys
import tempfile
import threading
import unittest
from unittest import mock

import forge_client as client
import forge_publications as publications

ROOT = pathlib.Path(__file__).resolve().parents[1]
TOKEN_A = "fk_" + "a" * 12 + "_" + "b" * 43
TOKEN_B = "fk_" + "c" * 12 + "_" + "d" * 43
ENV_NAME = "FORGE_ENV_FIXTURE_KEY"


class Handler(http.server.BaseHTTPRequestHandler):
    def log_message(self, *_): pass

    def do_GET(self):
        self.server.seen.append(self.headers.get("Authorization"))
        value = {"error": TOKEN_A} if self.server.fail else {"publications": [], "diagnostic": TOKEN_A}
        raw = json.dumps(value).encode()
        self.send_response(401 if self.server.fail else 200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)


class EnvironmentTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(prefix="forge-env-fixture-")
        self.root = pathlib.Path(self.tmp.name).resolve()
        self.config = self.root / "account.json"
        self.key = self.root / "key"
        self.key.write_text(TOKEN_A + "\n"); self.key.chmod(0o600)
        self.server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.server.seen = []; self.server.fail = False
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True); self.thread.start()
        self.origin = "http://127.0.0.1:" + str(self.server.server_port)

    def tearDown(self):
        self.server.shutdown(); self.server.server_close(); self.thread.join(); self.tmp.cleanup()

    def cli(self, *args, values=None):
        env = {k: os.environ[k] for k in ["PATH", "HOME", "TMPDIR", "LANG", "LC_ALL"] if k in os.environ}
        env["PYTHONDONTWRITEBYTECODE"] = "1"; env.update(values or {})
        return subprocess.run([sys.executable, str(ROOT / "zkforge.py"), "--config", str(self.config), "--timeout", "3", *map(str, args)], env=env, capture_output=True, text=True, timeout=10)

    def configure_env(self):
        result = self.cli("configure", "--server", self.origin, "--api-key-env", ENV_NAME, values={ENV_NAME: TOKEN_A})
        self.assertEqual(result.returncode, 0, result.stderr)
        return result

    def test_new_default_directory_without_moving_existing_profiles(self):
        previous = self.root / ".config/forge-cloudflare/account.json"
        previous.parent.mkdir(mode=0o700, parents=True)
        previous.write_text("preserve existing explicit profile")
        env = {"PATH": os.environ["PATH"], "HOME": str(self.root), "PYTHONDONTWRITEBYTECODE": "1", ENV_NAME: TOKEN_A}
        result = subprocess.run([sys.executable, str(ROOT / "zkforge.py"), "configure", "--server", self.origin, "--api-key-env", ENV_NAME], env=env, capture_output=True, text=True, timeout=10)
        self.assertEqual(result.returncode, 0, result.stderr)
        target = self.root / ".config/zkir-download/account.json"
        self.assertEqual(json.loads(target.read_text())["api_key_env"], ENV_NAME)
        self.assertEqual(previous.read_text(), "preserve existing explicit profile")

    def write_config(self, value):
        self.config.write_text(json.dumps(value)); self.config.chmod(0o600)

    def test_reference_only_config_is_private_and_no_overwrite(self):
        result = self.configure_env(); before = self.config.read_bytes()
        self.assertEqual(json.loads(before), {"schema": 2, "server": self.origin, "api_key_env": ENV_NAME})
        self.assertEqual(stat.S_IMODE(self.config.stat().st_mode), 0o600)
        self.assertNotIn(TOKEN_A, before.decode() + result.stdout + result.stderr)
        again = self.cli("configure", "--server", self.origin, "--api-key-env", ENV_NAME, values={ENV_NAME: TOKEN_B})
        self.assertNotEqual(again.returncode, 0); self.assertEqual(self.config.read_bytes(), before)

    def test_runtime_resolves_current_value_and_missing_never_falls_back(self):
        self.configure_env()
        for token in [TOKEN_A, TOKEN_B]:
            result = self.cli("publications", values={ENV_NAME: token})
            self.assertEqual(result.returncode, 0, result.stderr); self.assertEqual(self.server.seen[-1], "Bearer " + token)
        before = len(self.server.seen)
        result = self.cli("publications", values={"FORGE_API_KEY": TOKEN_A})
        self.assertNotEqual(result.returncode, 0); self.assertIn("not set", result.stderr); self.assertEqual(len(self.server.seen), before)

    def test_existing_file_profile_ignores_exported_environment_key(self):
        result = self.cli("configure", "--server", self.origin, "--api-key-file", self.key)
        self.assertEqual(result.returncode, 0, result.stderr); self.assertEqual(json.loads(self.config.read_text())["schema"], 1)
        result = self.cli("publications", values={"FORGE_API_KEY": TOKEN_B, ENV_NAME: TOKEN_B})
        self.assertEqual(result.returncode, 0, result.stderr); self.assertEqual(self.server.seen, ["Bearer " + TOKEN_A])

    def test_missing_invalid_values_refuse_before_config_or_network(self):
        for value in [None, "", "not-a-credential", "x" * 513, "é" + TOKEN_A, TOKEN_A + "suffix"]:
            values = {} if value is None else {ENV_NAME: value}
            result = self.cli("configure", "--server", self.origin, "--api-key-env", ENV_NAME, values=values)
            self.assertNotEqual(result.returncode, 0); self.assertFalse(self.config.exists()); self.assertEqual(self.server.seen, [])
            if value: self.assertNotIn(value, result.stdout + result.stderr)
        self.write_config({"schema": 2, "server": self.origin, "api_key_env": ENV_NAME})
        for value in ["", "not-a-credential", "x" * 513, "é" + TOKEN_A]:
            result = self.cli("publications", values={ENV_NAME: value})
            self.assertNotEqual(result.returncode, 0); self.assertEqual(self.server.seen, [])

    def test_invalid_names_and_exclusive_flags_never_create_config(self):
        for name in ["bad-name", "1NAME", "A" * 129, TOKEN_A]:
            result = self.cli("configure", "--server", self.origin, "--api-key-env", name)
            self.assertNotEqual(result.returncode, 0); self.assertFalse(self.config.exists()); self.assertNotIn(TOKEN_A, result.stdout + result.stderr)
        for flags in [[], ["--api-key-file", self.key, "--api-key-env", ENV_NAME]]:
            result = self.cli("configure", "--server", self.origin, *flags, values={ENV_NAME: TOKEN_A})
            self.assertNotEqual(result.returncode, 0); self.assertFalse(self.config.exists())

    def test_closed_config_shapes_types_and_duplicates_refuse_without_network(self):
        base = {"schema": 2, "server": self.origin, "api_key_env": ENV_NAME}
        for changes in [{"api_key_file": str(self.key)}, {"schema": True}, {"api_key_env": 3}, {"schema": 1}, {"unexpected": True}]:
            self.write_config({**base, **changes}); result = self.cli("publications", values={ENV_NAME: TOKEN_A})
            self.assertNotEqual(result.returncode, 0); self.assertEqual(self.server.seen, [])
        raw = json.dumps(base)[:-1] + ',"api_key_env":"OTHER"}'
        self.config.write_text(raw); result = self.cli("publications", values={ENV_NAME: TOKEN_A})
        self.assertNotEqual(result.returncode, 0); self.assertEqual(self.server.seen, [])

    def test_success_and_server_error_redact_credentials(self):
        self.configure_env()
        for fail in [False, True]:
            self.server.fail = fail; result = self.cli("publications", values={ENV_NAME: TOKEN_A})
            text = result.stdout + result.stderr
            self.assertEqual(result.returncode == 0, not fail)
            self.assertNotIn(TOKEN_A, text); self.assertIn("[REDACTED]", text)

    def test_actual_child_environment_excludes_selected_key_without_parent_mutation(self):
        with mock.patch.dict(os.environ, {ENV_NAME: TOKEN_A, "FORGE_API_KEY": TOKEN_B, "KEEP_MARKER": "retained"}, clear=True):
            env = publications.child_environment(ENV_NAME)
            script = "import os,json; print(json.dumps({k:os.environ.get(k) for k in ['FORGE_ENV_FIXTURE_KEY','FORGE_API_KEY','KEEP_MARKER']}))"
            result = subprocess.run([sys.executable, "-c", script], env=env, capture_output=True, text=True, timeout=5)
            self.assertEqual(result.returncode, 0); self.assertEqual(json.loads(result.stdout), {ENV_NAME: None, "FORGE_API_KEY": None, "KEEP_MARKER": "retained"})
            self.assertEqual(os.environ[ENV_NAME], TOKEN_A); self.assertEqual(os.environ["FORGE_API_KEY"], TOKEN_B)


if __name__ == "__main__": unittest.main()
