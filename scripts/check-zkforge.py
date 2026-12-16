#!/usr/bin/env python3
"""Focused acceptance checks for the direct account lifecycle client."""
import hashlib
import copy
import http.server
import json
import os
import pathlib
import subprocess
import tempfile
import threading
import unittest
import time
from unittest import mock
import forge_client as CLIENT

ROOT = pathlib.Path(__file__).resolve().parents[1]
CLI = ROOT / "zkforge.py"
TOKEN = "fk_aaaaaaaaaaaa_" + "b" * 43
SOURCE_ID = "s" * 24
JOB_ID = "j" * 24
RAW = b'{"version":{"major":3,"minor":0}}'
MEMBERS = {kind: value for kind, value in {
    "source": RAW, "binary_ir": b"binary", "prover": b"prover", "verifier": b"verifier"
}.items()}
DIGESTS = {kind: hashlib.sha256(value).hexdigest() for kind, value in MEMBERS.items()}
PROFILE = "zkir3-3a7ae036/zkir-3.0.0-rc.1/transient-2.1.0/base-1.0.0/serialize-1.1.0/proofs-0.7.1/circuits-6.1.0/stdlib-1.1.0/curves-0.2.0/ir-source-v3-generic/forge-recipe-v1"
DESCRIPTOR = {"schema": 1, "input_format": "midnight-zkir-v3-json", "input_version": {"major": 3, "minor": 0}, "materialized": True,
              "serialization": {"binary_ir": "ir-source[v3-generic]", "prover_key": "prover-key[v7](ir-source[v3-generic])", "verifier_key": "verifier-key[v6]"},
              "keygen_recipe": "library-keygen/default-options/no-rng",
              "record": {"format": "midnight-zkir-v3-json", "worker": {"profile": PROFILE, "source_revision": "3a7ae0361d03e6eed4fc91e31f6600f334f605d5", "build_fingerprint": "1" * 64, "executable_sha256": "2" * 64}, "schema": 1, "bundle_id": "a" * 64, "name": "sample",
                         "source": {"kind": "source", "digest": DIGESTS["source"], "size": len(MEMBERS["source"])},
                         "derivation_id": "b" * 64, "artifact_set_id": "c" * 64, "profile": PROFILE,
                         "build_fingerprint": "d" * 64, "ledger_revision": "3a7ae0361d03e6eed4fc91e31f6600f334f605d5",
                         "parameter_digest": "f" * 64, "k": 11,
                         "artifacts": [{"kind": kind, "digest": DIGESTS[kind], "size": len(MEMBERS[kind])} for kind in ("binary_ir", "prover", "verifier")],
                         "generation_ms": None}}
DESCRIPTOR_BYTES = json.dumps(DESCRIPTOR, separators=(",", ":")).encode()


def source_view():
    return {"id": SOURCE_ID, "operation_id": "o" * 24, "name": "sample", "requested_selector": "zkir3",
            "raw_sha256": DIGESTS["source"], "raw_bytes": len(RAW), "state": "imported", "stage": "imported",
            "native_bundle_id": "a" * 64, "observed_profile": None, "derivation_id": None,
            "artifact_set_id": None, "materialized": False, "artifacts": [], "error": None,
            "created_at": 1, "updated_at": 1}


def receipt():
    return {"bundle_id": "a" * 64, "derivation_id": "b" * 64, "artifact_set_id": "c" * 64,
            "descriptor_sha256": hashlib.sha256(DESCRIPTOR_BYTES).hexdigest(),
            "members": {kind: {"sha256": DIGESTS[kind], "bytes": len(MEMBERS[kind])} for kind in MEMBERS}}


class Handler(http.server.BaseHTTPRequestHandler):
    def log_message(self, *_): pass
    def authorized(self): return self.headers.get("Authorization") == "Bearer " + TOKEN
    def send_json(self, status, value):
        body = json.dumps(value, separators=(",", ":")).encode()
        self.send_response(status); self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body))); self.end_headers(); self.wfile.write(body)
    def do_POST(self):
        if not self.authorized(): return self.send_json(401, {"error": "unauthorized"})
        length = int(self.headers.get("Content-Length", "0")); body = self.rfile.read(length)
        self.server.calls.append(("POST", self.path, body, self.headers.get("Idempotency-Key")))
        if self.path.startswith("/v1/sources?"):
            if body != RAW: return self.send_json(400, {"error": "invalid_input"})
            return self.send_json(201, {"source": source_view()})
        if self.path == f"/v1/sources/{SOURCE_ID}/forges":
            return self.send_json(202, {"job": {"id": JOB_ID, "state": getattr(self.server, "forge_state", "accepted"), "stage": "accepted"}})
        return self.send_json(404, {"error": "not_found"})
    def do_GET(self):
        if not self.authorized(): return self.send_json(401, {"error": "unauthorized"})
        self.server.calls.append(("GET", self.path, b"", None))
        if getattr(self.server, "echo_error", False): return self.send_json(400, {"error": TOKEN})
        if getattr(self.server, "trickle", False):
            self.send_response(200); self.send_header("Content-Type", "application/json"); self.end_headers()
            try:
                for _ in range(50): self.wfile.write(b" "); self.wfile.flush(); time.sleep(.05)
            except (BrokenPipeError, ConnectionResetError): pass
            return
        if self.path == "/v1/sources?limit=20": return self.send_json(200, {"sources": [source_view()], "next_cursor": None})
        if self.path == f"/v1/sources/{SOURCE_ID}": return self.send_json(200, {"source": source_view()})
        if self.path == f"/v1/jobs/{JOB_ID}":
            return self.send_json(200, {"job": {"profile": "zkir3", "id": JOB_ID, "name": "sample", "state": getattr(self.server, "job_state", "published"), "stage": getattr(self.server, "stage_override", "published"), "bundle_id": "a" * 64, "receipt": receipt() if getattr(self.server, "job_state", "published") == "published" else None, "error": None, "created_at": 1, "updated_at": 2}})
        prefix = f"/v1/jobs/{JOB_ID}/artifacts/"
        if self.path.startswith(prefix):
            kind = self.path[len(prefix):]
            if kind == "descriptor": data, content_type = DESCRIPTOR_BYTES, "application/json"
            else: data, content_type = MEMBERS.get(kind), "application/octet-stream"
            if data is None: return self.send_json(404, {"error": "not_found"})
            if kind == "descriptor" and getattr(self.server, "corrupt_descriptor", False): data += b"corrupt"
            if kind != "descriptor" and hasattr(self.server, "before_artifact_send"): self.server.before_artifact_send()
            if getattr(self.server, "corrupt", False) and kind != "descriptor": data += b"corrupt"
            self.send_response(200); self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(len(data))); self.end_headers(); self.wfile.write(data); return
        return self.send_json(404, {"error": "not_found"})


class Check(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(); self.root = pathlib.Path(self.temp.name)
        self.key = self.root / "key"; self.key.write_text(TOKEN); self.key.chmod(0o600)
        self.config = self.root / "config.json"; self.source = self.root / "sample.zkir"; self.source.write_bytes(RAW)
        self.server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler); self.server.calls = []
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        self.origin = f"http://127.0.0.1:{self.server.server_port}"
    def tearDown(self): self.server.shutdown(); self.server.server_close(); self.temp.cleanup()
    def cli(self, *args):
        return subprocess.run(["python3", str(CLI), "--config", str(self.config), *map(str, args)], text=True, capture_output=True, timeout=10)
    def configure(self):
        result = self.cli("configure", "--server", self.origin, "--api-key-file", self.key)
        self.assertEqual(result.returncode, 0, result.stderr)

    # Acceptance: direct Python configuration stores only an absolute protected key reference.
    def test_configure_refuses_overwrite_and_never_persists_secret(self):
        self.configure(); value = json.loads(self.config.read_text())
        self.assertEqual(value, {"schema": 1, "server": self.origin, "api_key_file": str(self.key.absolute())})
        self.assertEqual(self.config.stat().st_mode & 0o777, 0o600); self.assertNotIn(TOKEN, self.config.read_text())
        again = self.cli("configure", "--server", self.origin, "--api-key-file", self.key)
        self.assertNotEqual(again.returncode, 0); self.assertIn("already exists", again.stderr)

    # Acceptance: malformed transport ports fail during configure/load without network or secret disclosure; defaults remain valid.
    def test_server_origin_port_validation_is_eager_and_bounded(self):
        for origin in ("http://127.0.0.1:abc", "http://127.0.0.1:65536", "http://127.0.0.1:0", "http://[::1"):
            result = self.cli("configure", "--server", origin, "--api-key-file", self.key)
            self.assertNotEqual(result.returncode, 0); self.assertNotIn("Traceback", result.stderr)
            self.assertNotIn(TOKEN, result.stdout + result.stderr); self.assertFalse(self.config.exists())
        for origin in ("http://127.0.0.1", "http://127.0.0.1:80", "https://example.test", "https://example.test:443"):
            self.assertEqual(CLIENT.server_url(origin), origin)

    def test_protected_config_rejects_malformed_port_before_key_or_network(self):
        for origin in ("http://127.0.0.1:nope", "http://127.0.0.1:65536", "http://127.0.0.1:0"):
            self.config.write_text(json.dumps({"schema": 1, "server": origin, "api_key_file": str(self.key)})); self.config.chmod(0o600)
            result = self.cli("list")
            self.assertNotEqual(result.returncode, 0); self.assertNotIn("Traceback", result.stderr)
            self.assertNotIn(TOKEN, result.stdout + result.stderr)
        self.assertEqual(self.server.calls, [])

    # Acceptance: upload/import, list, metadata, explicit forge and status use distinct routes.
    def test_direct_lifecycle_routes(self):
        self.configure()
        upload = self.cli("upload", self.source, "--name", "sample", "--idempotency-key", "upload-request-0001")
        self.assertEqual(upload.returncode, 0, upload.stderr); self.assertEqual(json.loads(upload.stdout)["source"]["id"], SOURCE_ID)
        for args in (("list",), ("metadata", SOURCE_ID), ("forge", SOURCE_ID, "--idempotency-key", "forge-request-0001"), ("status", JOB_ID)):
            result = self.cli(*args); self.assertEqual(result.returncode, 0, result.stderr)
        posts = [path for method, path, _, _ in self.server.calls if method == "POST"]
        self.assertEqual(posts, ["/v1/sources?name=sample&profile=zkir3", f"/v1/sources/{SOURCE_ID}/forges"])

    # Acceptance: downloads verify persisted receipt metadata and never overwrite a target.
    def test_verified_download_no_clobber_and_corruption_cleanup(self):
        self.configure(); output = self.root / "prover.key"
        result = self.cli("download", JOB_ID, "prover", "--output", output)
        self.assertEqual(result.returncode, 0, result.stderr); self.assertEqual(output.read_bytes(), MEMBERS["prover"])
        self.assertEqual(output.stat().st_mode & 0o777, 0o600)
        again = self.cli("download", JOB_ID, "prover", "--output", output)
        self.assertNotEqual(again.returncode, 0); self.assertEqual(output.read_bytes(), MEMBERS["prover"])
        output.unlink(); self.server.corrupt = True
        bad = self.cli("download", JOB_ID, "prover", "--output", output)
        self.assertNotEqual(bad.returncode, 0); self.assertFalse(output.exists())
        self.assertEqual(list(self.root.glob(".prover.key.zkforge-part-*")), [])

    # Acceptance: source names use the gateway's narrower grammar and protected config/key paths reject symlinks.
    def test_local_name_and_file_guards(self):
        self.configure()
        dotted = self.cli("upload", self.source, "--name", "bad.name", "--idempotency-key", "upload-request-0002")
        self.assertNotEqual(dotted.returncode, 0); self.assertEqual(self.server.calls, [])
        self.config.unlink(); link = self.root / "key-link"; link.symlink_to(self.key)
        bad = self.cli("configure", "--server", self.origin, "--api-key-file", link)
        self.assertNotEqual(bad.returncode, 0)

    def test_published_forge_replay_accepts_short_job_without_retry(self):
        self.configure(); self.server.forge_state = "published"
        result = self.cli("forge", SOURCE_ID, "--idempotency-key", "replay-request-0001")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(json.loads(result.stdout)["job"]["state"], "published")
        self.assertEqual(len([call for call in self.server.calls if call[0] == "POST"]), 1)

    def test_nonpublished_download_has_clear_error_without_artifact_request(self):
        self.configure(); self.server.job_state = "unknown"; output = self.root / "unknown.prover"
        result = self.cli("download", JOB_ID, "prover", "--output", output)
        self.assertNotEqual(result.returncode, 0); self.assertIn("published", result.stderr)
        self.assertNotIn("Traceback", result.stderr); self.assertFalse(output.exists())
        self.assertFalse(any("/artifacts/" in call[1] for call in self.server.calls))

    def test_replaced_partial_cannot_publish_or_delete_foreign_file(self):
        self.configure(); output = self.root / "replace.prover"; replaced = []
        def replace_partial():
            files = list(self.root.glob(".replace.prover.zkforge-part-*"))
            self.assertEqual(len(files), 1); partial = files[0]
            partial.unlink(); partial.write_bytes(b"FOREIGN REPLACEMENT"); partial.chmod(0o600); replaced.append(partial)
        self.server.before_artifact_send = replace_partial
        result = self.cli("download", JOB_ID, "prover", "--output", output)
        self.assertNotEqual(result.returncode, 0); self.assertFalse(output.exists())
        self.assertEqual(len(replaced), 1); self.assertEqual(replaced[0].read_bytes(), b"FOREIGN REPLACEMENT")

    def test_corrupt_descriptor_is_rejected_before_output(self):
        self.configure(); self.server.corrupt_descriptor = True; output = self.root / "descriptor.prover"
        result = self.cli("download", JOB_ID, "prover", "--output", output)
        self.assertNotEqual(result.returncode, 0); self.assertFalse(output.exists())
        self.assertFalse(any(call[1].endswith("/artifacts/prover") for call in self.server.calls))

    def test_malformed_protected_config_has_bounded_error_without_network(self):
        for server, keyfile in ((self.origin, None), (self.origin, []), (None, str(self.key)), ([], str(self.key))):
            self.config.write_text(json.dumps({"schema": 1, "server": server, "api_key_file": keyfile})); self.config.chmod(0o600)
            result = self.cli("list")
            self.assertNotEqual(result.returncode, 0); self.assertNotIn("Traceback", result.stderr)
        self.assertEqual(self.server.calls, [])

    def test_echoed_credentials_are_redacted_from_error_and_success(self):
        self.configure(); self.server.echo_error = True
        failure = self.cli("list"); self.assertNotEqual(failure.returncode, 0)
        self.assertFalse(TOKEN in failure.stdout + failure.stderr, "error credential leaked")
        self.server.echo_error = False; self.server.stage_override = TOKEN
        success = self.cli("status", JOB_ID); self.assertEqual(success.returncode, 0, "status failed")
        self.assertFalse(TOKEN in success.stdout + success.stderr, "success credential leaked")
        legacy = subprocess.run(["python3", str(ROOT / "scripts/forge-publish.py"), "status", "--server", self.origin, "--api-key-file", str(self.key), "--job", JOB_ID], capture_output=True, text=True, timeout=10)
        self.assertEqual(legacy.returncode, 0); self.assertFalse(TOKEN in legacy.stdout + legacy.stderr, "legacy credential leaked")


    def test_equal_and_space_timeout_deadlines_bound_real_trickle(self):
        self.configure(); self.server.trickle = True
        for option in (("--timeout", "0.2"), ("--timeout=0.2",)):
            started = time.monotonic(); result = self.cli(*option, "status", JOB_ID)
            self.assertEqual(result.returncode, 2, "direct trickle deadline did not interrupt")
            self.assertLess(time.monotonic() - started, 1.5)
            started = time.monotonic()
            legacy = subprocess.run(["python3", str(ROOT / "scripts/forge-publish.py"), "status", "--server", self.origin, "--api-key-file", str(self.key), "--job", JOB_ID, *option], capture_output=True, text=True, timeout=5)
            self.assertEqual(legacy.returncode, 2, "legacy trickle deadline did not interrupt")
            self.assertLess(time.monotonic() - started, 1.5)

    def test_default_deadline_is_armed_from_parsed_arguments(self):
        self.configure()
        with mock.patch.object(CLIENT, "arm_deadline") as arm, mock.patch.object(CLIENT, "emit"):
            self.assertEqual(CLIENT.main(["--config", str(self.config), "list"]), 0)
        arm.assert_called_once_with(30.0)

    def test_same_size_source_and_credential_rewrites_are_rejected(self):
        for path, reader in ((self.source, CLIENT.source_bytes), (self.key, CLIENT.credential)):
            if path == self.source: path.write_bytes(b"a" * 70000)
            before = path.stat(); real_read = os.read; changed = False
            def mutate(fd, count):
                nonlocal changed
                data = real_read(fd, count)
                if not changed:
                    changed = True
                    with path.open("r+b") as stream: stream.write(b"z" * before.st_size); stream.flush(); os.fsync(stream.fileno())
                    os.utime(path, ns=(before.st_atime_ns, before.st_mtime_ns))
                return data
            with mock.patch.object(CLIENT.os, "read", side_effect=mutate):
                with self.assertRaises(RuntimeError): reader(path)

    def test_failed_config_write_preserves_foreign_replacement(self):
        def replace_and_fail(_):
            self.config.unlink(); self.config.write_bytes(b"FOREIGN CONFIG"); self.config.chmod(0o600)
            raise OSError("synthetic fsync failure")
        with mock.patch.object(CLIENT.os, "fsync", side_effect=replace_and_fail):
            with self.assertRaises(OSError): CLIENT.configure(self.config, self.origin, self.key)
        self.assertEqual(self.config.read_bytes(), b"FOREIGN CONFIG")

    # Acceptance: a deadline immediately after a real successful link removes the exact FD-owned destination and partial.
    def test_deadline_after_real_link_cleans_owned_destination_without_link_flag(self):
        output = self.root / "linked-deadline.prover"; real_link = os.link
        def link_then_deadline(source, destination, **kwargs):
            real_link(source, destination, **kwargs)
            raise CLIENT.ClientDeadline("synthetic post-link deadline")
        with mock.patch.object(CLIENT.os, "link", side_effect=link_then_deadline):
            with self.assertRaises(CLIENT.ClientDeadline): CLIENT._download(self.origin, TOKEN, JOB_ID, "prover", output, 5)
        self.assertFalse(output.exists()); self.assertEqual(list(self.root.glob(".linked-deadline.prover.zkforge-part-*")), [])

    # Acceptance: cleanup after that deadline preserves destination and partial names replaced by foreign inodes.
    def test_deadline_after_link_preserves_foreign_replacements(self):
        output = self.root / "foreign-deadline.prover"; real_link = os.link
        def link_replace_then_deadline(source, destination, **kwargs):
            real_link(source, destination, **kwargs)
            os.unlink(destination, dir_fd=kwargs["dst_dir_fd"]); os.unlink(source, dir_fd=kwargs["src_dir_fd"])
            for name, value, dirfd in ((destination, b"FOREIGN OUTPUT", kwargs["dst_dir_fd"]), (source, b"FOREIGN PARTIAL", kwargs["src_dir_fd"])):
                replacement = os.open(name, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600, dir_fd=dirfd)
                try: os.write(replacement, value)
                finally: os.close(replacement)
            raise CLIENT.ClientDeadline("synthetic post-replacement deadline")
        with mock.patch.object(CLIENT.os, "link", side_effect=link_replace_then_deadline):
            with self.assertRaises(CLIENT.ClientDeadline): CLIENT._download(self.origin, TOKEN, JOB_ID, "prover", output, 5)
        self.assertEqual(output.read_bytes(), b"FOREIGN OUTPUT")
        self.assertEqual(next(self.root.glob(".foreign-deadline.prover.zkforge-part-*")).read_bytes(), b"FOREIGN PARTIAL")

    def test_link_time_partial_replacement_never_returns_verified_success(self):
        output = self.root / "link-race.prover"; real_link = os.link
        def swap_then_link(source, destination, **kwargs):
            os.unlink(source, dir_fd=kwargs["src_dir_fd"])
            fd = os.open(source, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600, dir_fd=kwargs["src_dir_fd"])
            try: os.write(fd, b"FOREIGN AT LINK")
            finally: os.close(fd)
            return real_link(source, destination, **kwargs)
        with mock.patch.object(CLIENT.os, "link", side_effect=swap_then_link):
            with self.assertRaises(RuntimeError): CLIENT._download(self.origin, TOKEN, JOB_ID, "prover", output, 5)
        self.assertEqual(output.read_bytes(), b"FOREIGN AT LINK")
        self.assertEqual(next(self.root.glob(".link-race.prover.zkforge-part-*")).read_bytes(), b"FOREIGN AT LINK")


    def test_typed_source_and_qualified_descriptor_metadata_are_not_coerced(self):
        for invalid in (None, 42, []):
            value = source_view(); value["name"] = invalid
            with self.assertRaises(RuntimeError): CLIENT.validate_source(value)
        for field, value in (("k", True), ("k", -1), ("generation_ms", 12), ("worker", "wrong"), ("format", "wrong")):
            descriptor = copy.deepcopy(DESCRIPTOR); descriptor["record"][field] = value
            data = json.dumps(descriptor).encode(); pin = receipt(); pin["descriptor_sha256"] = hashlib.sha256(data).hexdigest()
            with self.assertRaises(RuntimeError): CLIENT.validate_descriptor(data, pin)


class V3Profiles(unittest.TestCase):
    def test_exact_profiles_and_retired_source_rejection(self):
        for selector, spec in CLIENT.PROFILES.items():
            raw = json.dumps({"version": {"major": 3, "minor": spec["minor"]}}).encode()
            self.assertEqual(CLIENT.source_profile(raw), selector)
            self.assertEqual(CLIENT.source_profile(raw, selector), selector)
            with self.assertRaises(RuntimeError): CLIENT.source_profile(raw, "zkir31" if selector == "zkir3" else "zkir3")
        for version in ({"major":2,"minor":0}, {"major":3,"minor":2}, {"major":3,"minor":True}):
            with self.assertRaises(RuntimeError): CLIENT.source_profile(json.dumps({"version":version}).encode())
    def test_download_binds_both_worker_graphs_and_rejects_v2(self):
        for selector, spec in CLIENT.PROFILES.items():
            d = copy.deepcopy(DESCRIPTOR); d["input_format"] = spec["format"];d["input_version"]={"major":3,"minor":spec["minor"]}
            r=d["record"];r["format"]=spec["format"];r["profile"]=spec["profile"];r["ledger_revision"]=spec["ledger_revision"]
            r["worker"].update(profile=spec["profile"],source_revision=spec["source_revision"]);d["serialization"]["verifier_key"]=spec["verifier_tag"]
            raw=json.dumps(d).encode(); pin=receipt();pin["descriptor_sha256"]=hashlib.sha256(raw).hexdigest();self.assertEqual(CLIENT.validate_descriptor(raw,pin),d)
            for field in ("worker", "version", "v2"):
                bad=copy.deepcopy(d)
                if field=="worker":bad["record"]["worker"]["source_revision"]="0"*40
                elif field=="version":bad["input_version"]["minor"]=1-spec["minor"]
                else:bad["input_format"]="midnight-zkir-v2-json";bad["input_version"]={"major":2,"minor":0}
                raw=json.dumps(bad).encode();pin["descriptor_sha256"]=hashlib.sha256(raw).hexdigest()
                with self.assertRaises(RuntimeError):CLIENT.validate_descriptor(raw,pin)

class DownloadProfileBinding(unittest.TestCase):
    def test_coherent_other_profile_descriptor_is_rejected_before_output(self):
        import io
        from email.message import Message
        for job_selector, descriptor_selector in (("zkir3","zkir31"),("zkir31","zkir3")):
            spec=CLIENT.PROFILES[descriptor_selector];d=copy.deepcopy(DESCRIPTOR)
            raw=json.dumps({"version":{"major":3,"minor":spec["minor"]}}).encode()
            d["input_format"]=spec["format"];d["input_version"]={"major":3,"minor":spec["minor"]}
            r=d["record"];r["format"]=spec["format"];r["profile"]=spec["profile"];r["ledger_revision"]=spec["ledger_revision"];r["worker"].update(profile=spec["profile"],source_revision=spec["source_revision"])
            r["source"].update(digest=hashlib.sha256(raw).hexdigest(),size=len(raw));d["serialization"]["verifier_key"]=spec["verifier_tag"]
            encoded=json.dumps(d).encode();pin=receipt();pin["descriptor_sha256"]=hashlib.sha256(encoded).hexdigest();pin["members"]["source"]={"sha256":r["source"]["digest"],"bytes":len(raw)}
            self.assertEqual(CLIENT.validate_descriptor(encoded,pin),d)
            response=io.BytesIO(encoded);response.headers=Message();response.headers["Content-Type"]="application/json";response.headers["Content-Length"]=str(len(encoded))
            with tempfile.TemporaryDirectory() as directory, mock.patch.object(CLIENT,"status",return_value={"id":JOB_ID,"state":"published","profile":job_selector,"receipt":pin}), mock.patch.object(CLIENT,"_open",return_value=response) as opened:
                output=pathlib.Path(directory)/"key"
                with self.assertRaisesRegex(RuntimeError,"profiles do not match"):CLIENT._download("http://127.0.0.1:1",TOKEN,JOB_ID,"prover",output,1)
                self.assertFalse(output.exists());self.assertEqual(opened.call_count,1)

if __name__ == "__main__": unittest.main()
