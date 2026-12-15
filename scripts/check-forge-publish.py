#!/usr/bin/env python3
import http.server
import importlib.util
import json
import os
import pathlib
import subprocess
import tempfile
import threading
import time
import unittest
from unittest import mock

ROOT = pathlib.Path(__file__).resolve().parents[1]
SCRIPT = ROOT / "scripts/forge-publish.py"
SPEC = importlib.util.spec_from_file_location("forge_publish", SCRIPT)
FORGE_PUBLISH = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(FORGE_PUBLISH)
TOKEN = "fk_aaaaaaaaaaaa_" + "b" * 43
JOB = "j" * 24

class Handler(http.server.BaseHTTPRequestHandler):
    def log_message(self, *args): pass
    def auth(self): return self.headers.get("Authorization") == "Bearer " + TOKEN
    def do_POST(self):
        if not self.auth(): self.send_response(401); self.end_headers(); return
        body = self.rfile.read(int(self.headers["Content-Length"])); self.server.received = body
        self.reply({"job": {"id": JOB, "state": "accepted", "stage": "accepted"}})
    def do_GET(self):
        if not self.auth(): self.send_response(401); self.end_headers(); return
        self.reply({"job": {"profile": "zkir3", "id": JOB, "state": "published", "stage": "published", "receipt": {"bundle_id": "a" * 64}}})
    def reply(self, value):
        body = json.dumps(value).encode(); self.send_response(200); self.send_header("Content-Type", "application/json"); self.send_header("Content-Length", str(len(body))); self.end_headers(); self.wfile.write(body)

class RedirectHandler(http.server.BaseHTTPRequestHandler):
    def log_message(self, *args): pass
    def do_GET(self): self.redirect()
    def do_POST(self): self.rfile.read(int(self.headers.get("Content-Length", "0"))); self.redirect()
    def redirect(self): self.send_response(307); self.send_header("Location", self.server.destination); self.end_headers()

class Destination(http.server.BaseHTTPRequestHandler):
    def log_message(self, *args): pass
    def do_GET(self): self.server.contacted = True; self.send_response(500); self.end_headers()
    def do_POST(self): self.server.contacted = True; self.send_response(500); self.end_headers()

class BoundedHandler(http.server.BaseHTTPRequestHandler):
    def log_message(self, *args): pass
    def do_GET(self):
        self.send_response(200); self.send_header("Content-Type", "application/json")
        if self.server.behavior == "oversize":
            self.send_header("Content-Length", "1000000000"); self.end_headers(); return
        self.end_headers()
        try:
            for _ in range(50):
                self.wfile.write(b" "); self.wfile.flush(); time.sleep(.05)
        except (BrokenPipeError, ConnectionResetError): pass

class Check(unittest.TestCase):
    def files(self, root):
        key = root / "key"; key.write_text(TOKEN); key.chmod(0o600)
        source = root / "x.zkir"; source.write_bytes(b'{"version":{"major":3,"minor":0}}')
        return key, source
    def cli(self, *args, timeout=10): return subprocess.run(["python3", str(SCRIPT), *map(str, args)], capture_output=True, text=True, timeout=timeout)
    def test_publish_and_status(self):
        with tempfile.TemporaryDirectory() as directory:
            root = pathlib.Path(directory); key, source = self.files(root); server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler); threading.Thread(target=server.serve_forever, daemon=True).start(); base = f"http://127.0.0.1:{server.server_port}"
            try:
                run = self.cli("publish", "--server", base, "--api-key-file", key, "--zkir", source, "--name", "x"); self.assertEqual(run.returncode, 0, run.stderr); self.assertEqual(server.received, b'{"version":{"major":3,"minor":0}}'); self.assertEqual(json.loads(run.stdout)["status"], "published")
                status = self.cli("status", "--server", base, "--api-key-file", key, "--job", JOB); self.assertEqual(status.returncode, 0, status.stderr)
            finally: server.shutdown(); server.server_close()
    def test_credential_permissions_symlink_and_size(self):
        with tempfile.TemporaryDirectory() as directory:
            root = pathlib.Path(directory); key, _ = self.files(root); key.chmod(0o644)
            run = self.cli("status", "--server", "http://127.0.0.1:1", "--api-key-file", key, "--job", JOB); self.assertNotEqual(run.returncode, 0); self.assertIn("current-owner", run.stderr)
            key.chmod(0o600); link = root / "link"; link.symlink_to(key)
            run = self.cli("status", "--server", "http://127.0.0.1:1", "--api-key-file", link, "--job", JOB); self.assertNotEqual(run.returncode, 0)
            key.write_text("x" * 513)
            run = self.cli("status", "--server", "http://127.0.0.1:1", "--api-key-file", key, "--job", JOB); self.assertIn("too large", run.stderr)
    def test_source_descriptor_rejects_path_swap_and_growth_at_read_cap(self):
        with tempfile.TemporaryDirectory() as directory:
            root = pathlib.Path(directory); source = root / "x.zkir"; source.write_bytes(b"original")
            original = root / "original.zkir"; real_open = os.open
            def swap_then_open(target, flags):
                source.rename(original); source.write_bytes(b"replacement")
                return real_open(target, flags)
            with mock.patch.object(FORGE_PUBLISH.os, "open", side_effect=swap_then_open) as opened:
                with self.assertRaisesRegex(SystemExit, "changed while opening"):
                    FORGE_PUBLISH.source_bytes(source)
                self.assertEqual(opened.call_count, 1)

            source.write_bytes(b"a" * FORGE_PUBLISH.MAX_SOURCE)
            real_read = os.read; read_bytes = 0; grew = False
            def grow_during_read(fd, size):
                nonlocal read_bytes, grew
                chunk = real_read(fd, size); read_bytes += len(chunk)
                if not grew:
                    grew = True
                    with source.open("ab") as handle: handle.write(b"x")
                return chunk
            with mock.patch.object(FORGE_PUBLISH.os, "read", side_effect=grow_during_read):
                with self.assertRaisesRegex(SystemExit, "changed while reading"):
                    FORGE_PUBLISH.source_bytes(source)
            self.assertLessEqual(read_bytes, FORGE_PUBLISH.MAX_SOURCE)

    def test_source_symlink_and_fifo_swaps_never_follow_or_block(self):
        with tempfile.TemporaryDirectory() as directory:
            root = pathlib.Path(directory); source = root / "source"; other = root / "other"
            other.write_bytes(b"not the selected input"); real_open = os.open
            for kind in ("symlink", "fifo"):
                with self.subTest(kind=kind):
                    source.write_bytes(b"selected")
                    def replace_then_open(path, flags):
                        self.assertTrue(flags & os.O_NOFOLLOW)
                        self.assertTrue(flags & os.O_NONBLOCK)
                        source.unlink()
                        if kind == "symlink": source.symlink_to(other)
                        else: os.mkfifo(source, 0o600)
                        return real_open(path, flags)
                    with mock.patch.object(FORGE_PUBLISH.os, "open", side_effect=replace_then_open):
                        with self.assertRaises(SystemExit): FORGE_PUBLISH.source_bytes(source)
                    source.unlink()
            source.write_bytes(b"x" * (FORGE_PUBLISH.MAX_SOURCE + 1))
            with mock.patch.object(FORGE_PUBLISH.os, "open") as opened:
                with self.assertRaises(SystemExit): FORGE_PUBLISH.source_bytes(source)
                opened.assert_not_called()

    def test_redirect_is_rejected_without_contacting_destination(self):
        with tempfile.TemporaryDirectory() as directory:
            root = pathlib.Path(directory); key, source = self.files(root)
            destination = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Destination); destination.contacted = False; threading.Thread(target=destination.serve_forever, daemon=True).start()
            redirect = http.server.ThreadingHTTPServer(("127.0.0.1", 0), RedirectHandler); redirect.destination = f"http://127.0.0.1:{destination.server_port}/stolen"; threading.Thread(target=redirect.serve_forever, daemon=True).start()
            try:
                run = self.cli("publish", "--server", f"http://127.0.0.1:{redirect.server_port}", "--api-key-file", key, "--zkir", source, "--name", "x"); self.assertNotEqual(run.returncode, 0); self.assertIn("redirect rejected", run.stderr); self.assertFalse(destination.contacted)
            finally: redirect.shutdown(); destination.shutdown(); redirect.server_close(); destination.server_close()
    def test_validation_and_bounded_response(self):
        with tempfile.TemporaryDirectory() as directory:
            root = pathlib.Path(directory); key, source = self.files(root)
            run = self.cli("publish", "--server", "http://example.com", "--api-key-file", key, "--zkir", source, "--name", "x"); self.assertNotEqual(run.returncode, 0); self.assertIn("loopback", run.stderr)
            run = self.cli("publish", "--server", "http://127.0.0.1:1", "--api-key-file", key, "--zkir", source, "--name", "x", "--timeout", "nan"); self.assertNotEqual(run.returncode, 0); self.assertIn("timeout", run.stderr)
            run = self.cli("status", "--server", "http://127.0.0.1:1", "--api-key-file", key, "--job", "bad"); self.assertNotEqual(run.returncode, 0); self.assertIn("job", run.stderr)
    def test_response_cap_and_absolute_trickle_deadline(self):
        with tempfile.TemporaryDirectory() as directory:
            key, _ = self.files(pathlib.Path(directory))
            server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), BoundedHandler); server.daemon_threads = True
            threading.Thread(target=server.serve_forever, daemon=True).start()
            try:
                server.behavior = "oversize"
                run = self.cli("status", "--server", f"http://127.0.0.1:{server.server_port}", "--api-key-file", key, "--job", JOB)
                self.assertNotEqual(run.returncode, 0); self.assertIn("too large", run.stderr)
                server.behavior = "trickle"; start = time.monotonic()
                run = self.cli("status", "--server", f"http://127.0.0.1:{server.server_port}", "--api-key-file", key, "--job", JOB, "--timeout", ".2")
                self.assertEqual(run.returncode, 2, run.stderr); self.assertLess(time.monotonic() - start, 1.5)
                self.assertEqual(json.loads(run.stdout)["status"], "unknown")
            finally: server.shutdown(); server.server_close()

if __name__ == "__main__": unittest.main()
