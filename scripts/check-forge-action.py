#!/usr/bin/env python3
"""Acceptance scenarios for the customer publishing composite Action (#84)."""
import argparse
import contextlib
import threading
import time
import sys
import base64
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import hashlib
import json
import os
import pathlib
import stat
import subprocess
import tarfile
import tempfile
import unittest
from unittest import mock

import forge_action
import forge_client
import forge_publications


class CustomerActionAcceptance(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(prefix="forge-action-test-")
        self.root = pathlib.Path(self.tmp.name)
        self.compiler = self.root / "compiler-output"
        self.compiler.mkdir()
        self.files = {
            "keys/alpha.prover": b"prover",
            "keys/alpha.verifier": b"verifier",
            "zkir/alpha.bzkir": b"binary",
            "zkir/alpha.zkir": json.dumps({"version": {"major": 3, "minor": 1}}).encode(),
            "compiler/contract-info.json": json.dumps({"compiler-version": "0.37.0", "runtime-version": "0.22.0", "circuits": [{"name": "alpha", "proof": True}]}).encode(),
        }
        manifest = {"manifest-version": "1", "compiler-version": "0.37.0", "runtime-version": "0.22.0"}
        for name, raw in self.files.items():
            first, leaf = name.split("/")
            manifest.setdefault(first, {"type": "directory"})[leaf] = {"type": "file", "size": len(raw), "hash": hashlib.sha256(raw).hexdigest()}
            path = self.compiler / name
            path.parent.mkdir(exist_ok=True)
            path.write_bytes(raw)
        (self.compiler / "compiler/contract-manifest.json").write_text(json.dumps(manifest))
        self.publisher = {"github_id": "102033808", "github_login": "Owner"}
        self.args = argparse.Namespace(
            from_compiler=self.compiler, contract_name="example", contract_version="1.0.0",
            zkir_version="3.1", description="Publisher claim", repository="https://github.com/owner/repo",
            revision="a" * 40, signing_key="b" * 40, source_dir=None, source_file=None,
            source_root=None, import_dir=None, package_url=None,
        )

    def tearDown(self):
        self.tmp.cleanup()

    def prepared(self):
        root, metadata, raw, manifest, info = forge_publications.prepare(forge_client, self.args, self.publisher)
        return root, metadata, raw, manifest, info

    def test_signed_mode_preserves_raw_metadata_signature_and_closed_inventory(self):
        _, metadata, raw, manifest, info = self.prepared()
        signature = b"-----BEGIN PGP SIGNATURE-----\nexisting\n-----END PGP SIGNATURE-----\n"
        tree = self.root / "prepared"
        for name, data in self.files.items():
            path = tree / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(data)
        (tree / "compiler/contract-manifest.json").write_bytes(manifest)
        meta_path = self.root / "publication.json"
        sig_path = self.root / "publication.json.asc"
        meta_path.write_bytes(raw)
        sig_path.write_bytes(signature)
        bundle = forge_action.load_signed(forge_client, forge_publications, tree, meta_path, sig_path, self.publisher)
        self.assertEqual(bundle.raw, raw)
        self.assertEqual(bundle.signature, signature.decode("ascii"))
        self.assertEqual(bundle.metadata, metadata)
        self.assertEqual(bundle.info_raw, info)
        (tree / "keys/alpha.prover").write_bytes(b"changed")
        with self.assertRaisesRegex(RuntimeError, "inventory|differs"):
            forge_action.load_signed(forge_client, forge_publications, tree, meta_path, sig_path, self.publisher)
        duplicate = raw[:-1] + b',"schema":"forge.publication/v1"}'
        meta_path.write_bytes(duplicate)
        with self.assertRaisesRegex(RuntimeError, "duplicate"):
            forge_action.load_signed(forge_client, forge_publications, tree, meta_path, sig_path, self.publisher)

    def test_context_is_push_or_dispatch_only_and_fork_fails_closed(self):
        base = {"GITHUB_EVENT_NAME": "push", "GITHUB_REPOSITORY": "owner/repo", "GITHUB_EVENT_PATH": str(self.root / "event.json")}
        pathlib.Path(base["GITHUB_EVENT_PATH"]).write_text(json.dumps({"repository": {"full_name": "owner/repo", "fork": False}}))
        forge_action.validate_context(base)
        for event in ("pull_request", "pull_request_target", "schedule"):
            with self.subTest(event=event), self.assertRaises(RuntimeError):
                forge_action.validate_context({**base, "GITHUB_EVENT_NAME": event})
        pathlib.Path(base["GITHUB_EVENT_PATH"]).write_text(json.dumps({"repository": {"full_name": "attacker/fork", "fork": True}}))
        with self.assertRaises(RuntimeError):
            forge_action.validate_context(base)

    def test_output_is_atomic_closed_and_workflow_command_safe(self):
        output = self.root / "github-output"
        output.touch(mode=0o600)
        receipt = {
            "id": "c" * 64, "state": "published", "pinned_base_url": "https://zkir.download/pinned/",
            "base_url": "https://zkir.download/moving/", "expected_manifest_hash": "d" * 64,
        }
        forge_action.write_outputs(output, receipt, "d" * 64, snapshot=True)
        text = output.read_text()
        self.assertIn("publication-id=" + "c" * 64, text)
        self.assertIn("provider-url=https://zkir.download/pinned/", text)
        self.assertIn("moving-base-url=https://zkir.download/moving/", text)
        before = text
        with self.assertRaises(RuntimeError):
            forge_action.write_outputs(output, {**receipt, "pinned_base_url": "https://good/%0A::warning::bad"}, "d" * 64, True)
        self.assertEqual(output.read_text(), before)

    def test_credential_file_is_strict_and_errors_do_not_reflect_it(self):
        key = self.root / "key"
        secret = "fk_0123456789ab_" + "A" * 43
        key.write_text(secret)
        key.chmod(0o600)
        self.assertEqual(forge_client.credential(key), secret)
        key.chmod(0o644)
        with self.assertRaisesRegex(RuntimeError, "0600") as observed:
            forge_client.credential(key)
        self.assertNotIn(secret, str(observed.exception))

    def test_signing_boundary_is_explicit_and_never_uses_git_fallback(self):
        with mock.patch.object(forge_publications.subprocess, "run") as run:
            run.return_value.returncode = 1
            run.return_value.stdout = ""
            with self.assertRaisesRegex(RuntimeError, "GPG signing failed"):
                forge_publications.sign_metadata(forge_client, b"{}", "b" * 40, 10)
            command = run.call_args.args[0]
            self.assertEqual(command[0], "gpg")
            self.assertIn("--local-user", command)
            self.assertNotIn("git", command)

    def test_runtime_archive_allowlist_is_exact(self):
        import importlib.util
        spec = importlib.util.spec_from_file_location("package_forge_action", pathlib.Path(__file__).with_name("package-forge-action.py"))
        package_customer_action = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(package_customer_action)
        archive = self.root / "one.tar.gz"
        archive2 = self.root / "two.tar.gz"
        package_customer_action.build(pathlib.Path(__file__).parents[1], archive)
        package_customer_action.build(pathlib.Path(__file__).parents[1], archive2)
        self.assertEqual(archive.read_bytes(), archive2.read_bytes())
        self.assertEqual(package_customer_action.members(archive), ["LICENSE", "action.yml", "scripts/forge_action.py", "scripts/forge_client.py", "scripts/forge_publications.py", "scripts/forge_sources.py"])
        extracted = self.root / "extracted"
        unrelated = self.root / "unrelated"
        extracted.mkdir()
        unrelated.mkdir()
        with tarfile.open(archive, "r:gz") as package:
            package.extractall(extracted)
        result = subprocess.run([sys.executable, str(extracted / "scripts/forge_action.py")], cwd=unrelated, env={"GITHUB_EVENT_NAME": "pull_request"}, capture_output=True, text=True, timeout=10)
        self.assertEqual(result.returncode, 1)
        self.assertIn("allowed only", result.stderr)
        self.assertNotIn("ModuleNotFoundError", result.stderr)

    @contextlib.contextmanager
    def http_fixture(self, fault=None, snapshot=False):
        if snapshot:
            self.args.contract_version = "snapshot"
        _, metadata, raw, manifest, info = self.prepared()
        identifier = hashlib.sha256(raw).hexdigest()
        signature = b"-----BEGIN PGP SIGNATURE-----\nfixture-only\n-----END PGP SIGNATURE-----\n"
        owner = self
        state = {"admit": 0, "commit": 0, "uploads": 0, "reads_auth": [], "raw": raw}
        key = self.root / "key"
        token = "fk_0123456789ab_" + "a" * 43
        key.write_text(token); key.chmod(0o600)
        meta_path, sig_path = self.root / "meta.json", self.root / "meta.asc"
        meta_path.write_bytes(raw); sig_path.write_bytes(signature)
        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *_): pass
            def send(self, value, status=200, raw=False):
                b = value if raw else json.dumps(value).encode()
                self.send_response(status); self.send_header("Content-Type", "application/octet-stream" if raw else "application/json"); self.send_header("Content-Length", str(len(b))); self.end_headers(); self.wfile.write(b)
            def do_GET(self):
                if self.path == "/v1/account":
                    if fault == "trickle":
                        b = json.dumps({"publisher": owner.publisher}).encode()
                        self.send_response(200); self.send_header("Content-Type", "application/json"); self.send_header("Content-Length", str(len(b))); self.end_headers()
                        try:
                            for byte in b:
                                self.wfile.write(bytes([byte])); self.wfile.flush(); time.sleep(0.2)
                        except (BrokenPipeError, ConnectionResetError): pass
                        return
                    if fault == "malformed-account": return self.send({"publisher": None})
                    return self.send({"publisher": owner.publisher})
                state["reads_auth"].append(self.headers.get("Authorization"))
                if fault == "redirect":
                    self.send_response(302); self.send_header("Location", "https://example.invalid/never"); self.end_headers(); return
                if self.path.endswith("publication.json"):
                    return self.send(raw + (b" " if fault == "public-corrupt" else b""), raw=True)
                if self.path.endswith("publication.json.asc"): return self.send(signature + (b"\n" if fault == "signature-different" else b""), raw=True)
                if self.path.endswith("contract-manifest.json"): return self.send(manifest, raw=True)
                self.send({}, 404)
            def do_POST(self):
                body = self.rfile.read(int(self.headers.get("Content-Length", "0")))
                if self.path == "/v1/contracts":
                    state["admit"] += 1
                    if fault == "reflect": return self.send({"error": token}, 400)
                    wire = json.loads(body)
                    state["raw_forwarded"] = base64.b64decode(wire["publication_b64"])
                    state["signature_forwarded"] = wire["signature"]
                    return self.send({"id": identifier, "state": "published" if fault in ("already-published", "signature-different") else "draft", **receipt})
                state["commit"] += 1
                if fault == "lost-commit":
                    self.close_connection = True
                    self.connection.close(); return
                self.send({**receipt, "id": "0" * 64} if fault == "forged-receipt" else receipt)
            def do_PUT(self):
                b = self.rfile.read(int(self.headers.get("Content-Length", "0")))
                relative = self.path.split("/files/", 1)[1]
                state["uploads"] += 1
                self.send({"path": relative, "bytes": len(b), "sha256": hashlib.sha256(b).hexdigest()})
        server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        origin = "http://127.0.0.1:" + str(server.server_port)
        base = f"{origin}/{self.publisher['github_id']}/zkir-3.1/example/{metadata['contract']['version']}/"
        receipt = {"id": identifier, "state": "published", "base_url": base, "pinned_base_url": base + identifier + "/" if snapshot else base, "expected_manifest_hash": metadata["integrity"]["manifest_sha256"]}
        # Admission state is separate from the final receipt.
        original_post = Handler.do_POST
        def post(handler):
            if handler.path == "/v1/contracts" and fault not in ("already-published", "signature-different"):
                length = int(handler.headers.get("Content-Length", "0")); body = handler.rfile.read(length); state["admit"] += 1
                if fault == "reflect": return handler.send({"error": token}, 400)
                wire = json.loads(body); state["raw_forwarded"] = base64.b64decode(wire["publication_b64"]); state["signature_forwarded"] = wire["signature"]
                return handler.send({"id": identifier, "state": "draft"})
            return original_post(handler)
        Handler.do_POST = post
        worker = threading.Thread(target=server.serve_forever, daemon=True); worker.start()
        event = self.root / "event.json"; event.write_text(json.dumps({"repository": {"full_name": "owner/repo", "fork": False}}))
        output = self.root / "output"; output.touch(mode=0o600)
        env = {**os.environ, "GITHUB_EVENT_NAME": "workflow_dispatch", "GITHUB_REPOSITORY": "owner/repo", "GITHUB_SHA": "a" * 40,
               "GITHUB_EVENT_PATH": str(event), "GITHUB_OUTPUT": str(output), "GITHUB_ACTION_PATH": str(pathlib.Path(__file__).parents[1]),
               "INPUT_SERVER": origin, "INPUT_API_KEY_FILE": str(key), "INPUT_COMPILER_DIR": str(self.compiler),
               "INPUT_SIGNED_METADATA_FILE": str(meta_path), "INPUT_SIGNED_SIGNATURE_FILE": str(sig_path), "INPUT_TIMEOUT": "10"}
        try: yield env, output, state, meta_path
        finally: server.shutdown(); server.server_close(); worker.join(timeout=2)

    def invoke(self, env):
        return subprocess.run([sys.executable, str(pathlib.Path(__file__).with_name("forge_action.py"))], env=env, cwd=self.root, capture_output=True, text=True, timeout=15)

    def test_actual_subprocess_preserves_signed_raw_and_emits_committed_outputs(self):
        with self.http_fixture() as (env, output, state, _):
            result = self.invoke(env)
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertEqual(state["admit"], 1); self.assertEqual(state["commit"], 1)
            self.assertEqual(state["raw_forwarded"], state["raw"])
            self.assertEqual(state["uploads"], 6)
            self.assertIn("publication-id=" + hashlib.sha256(state["raw"]).hexdigest(), output.read_text())
            self.assertTrue(state["reads_auth"]); self.assertTrue(all(x is None for x in state["reads_auth"]))

    def test_snapshot_output_is_pinned_and_moving_alias_separate(self):
        with self.http_fixture(snapshot=True) as (env, output, state, _):
            result = self.invoke(env); self.assertEqual(result.returncode, 0, result.stderr)
            values = dict(x.split("=", 1) for x in output.read_text().splitlines())
            self.assertEqual(values["provider-url"], values["moving-base-url"] + values["publication-id"] + "/")

    def test_corrupt_readback_forged_receipt_and_redirect_have_no_success_output(self):
        for fault in ["public-corrupt", "forged-receipt", "redirect", "malformed-account"]:
            with self.subTest(fault=fault), self.http_fixture(fault) as (env, output, state, _):
                result = self.invoke(env); self.assertNotEqual(result.returncode, 0); self.assertEqual(output.read_text(), "")
                self.assertNotIn("Traceback", result.stderr)

    def test_uncertain_commit_is_not_automatically_replayed(self):
        with self.http_fixture("lost-commit") as (env, output, state, _):
            result = self.invoke(env); self.assertNotEqual(result.returncode, 0)
            self.assertEqual(state["commit"], 1); self.assertEqual(state["admit"], 1); self.assertEqual(output.read_text(), "")
            self.assertNotIn("Traceback", result.stderr)

    def test_credential_echo_is_redacted_from_real_process(self):
        with self.http_fixture("reflect") as (env, output, state, _):
            result = self.invoke(env); self.assertNotEqual(result.returncode, 0)
            self.assertNotIn("fk_0123456789ab_" + "a" * 43, result.stdout + result.stderr + output.read_text())

    def test_composite_shell_treats_injection_as_data_and_conflict_is_prepublication(self):
        with self.http_fixture() as (env, output, state, _):
            marker = self.root / "must-not-exist"
            env["INPUT_DESCRIPTION"] = "$(touch " + str(marker) + ")"
            run_line = next(line.strip()[5:] for line in (pathlib.Path(__file__).parents[1] / "action.yml").read_text().splitlines() if line.strip().startswith("run: "))
            result = subprocess.run(["bash", "-c", run_line], env=env, cwd=self.root, capture_output=True, text=True, timeout=15)
            self.assertNotEqual(result.returncode, 0); self.assertFalse(marker.exists()); self.assertEqual(state["admit"], 0)

    def test_signed_mode_rejects_malformed_closed_schema_before_admission(self):
        for raw in [b"[]", b'{"schema":"forge.publication/v1"}', b'null']:
            with self.subTest(raw=raw), self.http_fixture() as (env, output, state, meta):
                meta.write_bytes(raw); result = self.invoke(env)
                self.assertNotEqual(result.returncode, 0); self.assertEqual(state["admit"], 0); self.assertNotIn("Traceback", result.stderr)

    def test_presigned_v2_sources_load_without_resolution_or_resigning(self):
        source = self.root / "source"; source.mkdir(); (source / "main.compact").write_text("import CompactStandardLibrary;")
        self.args.source_dir = source
        prepared, metadata, raw, manifest, _ = self.prepared()
        for item in metadata["files"]:
            if item["path"].startswith("sources/"):
                p = self.compiler / item["path"]; p.parent.mkdir(parents=True, exist_ok=True)
                p.write_bytes(forge_publications.read_bundle_file(forge_client, prepared, item["path"]))
        meta, signature = self.root / "v2.json", self.root / "v2.asc"
        meta.write_bytes(raw); signature.write_text("-----BEGIN PGP SIGNATURE-----\nfixture\n-----END PGP SIGNATURE-----")
        with mock.patch.object(forge_publications, "sign_metadata", side_effect=AssertionError("must not sign")):
            loaded = forge_action.load_signed(forge_client, forge_publications, self.compiler, meta, signature, self.publisher)
        self.assertEqual(loaded.raw, raw)
        (self.compiler / "sources/project/main.compact").write_text("changed")
        with self.assertRaises(RuntimeError): forge_action.load_signed(forge_client, forge_publications, self.compiler, meta, signature, self.publisher)

    def test_existing_identical_publication_replays_without_upload_or_signature_byte_equality(self):
        with self.http_fixture("already-published") as (env, output, state, _):
            result = self.invoke(env)
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertEqual(state["admit"], 1); self.assertEqual(state["uploads"], 0); self.assertEqual(state["commit"], 0)
            self.assertIn("publication-id=", output.read_text())

    def test_existing_signer_mode_success_wiring_uses_explicit_fake_gpg_not_a_real_key(self):
        with self.http_fixture() as (env, output, state, _):
            tools = self.root / "fake-tools"; tools.mkdir()
            gpg = tools / "gpg"
            gpg.write_text("#!" + sys.executable + "\nimport pathlib,sys\nraw=sys.stdin.buffer.read()\nassert raw\npathlib.Path(sys.argv[sys.argv.index('--output')+1]).write_text('-----BEGIN PGP SIGNATURE-----\\nsynthetic invocation fixture only\\n-----END PGP SIGNATURE-----\\n')\n")
            gpg.chmod(0o700)
            env.update(INPUT_SIGNED_METADATA_FILE="", INPUT_SIGNED_SIGNATURE_FILE="", INPUT_SIGNING_FINGERPRINT="b" * 40,
                       INPUT_CONTRACT_NAME="example", INPUT_CONTRACT_VERSION="1.0.0", INPUT_ZKIR_VERSION="3.1", INPUT_DESCRIPTION="Publisher claim",
                       INPUT_REPOSITORY="https://github.com/owner/repo", INPUT_REVISION="a" * 40)
            env["PATH"] = str(tools) + os.pathsep + env["PATH"]
            result = self.invoke(env)
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertEqual(state["raw_forwarded"], state["raw"])
            self.assertIn("synthetic invocation fixture only", state["signature_forwarded"])
            self.assertIn("provider-url=", output.read_text())

    def test_signing_provenance_is_explicit_and_never_derived_from_private_context(self):
        cases = [(None, None), ("https://github.com/public/contract", None),
                 ("https://github.com/public/contract", "c" * 40), (None, "c" * 40)]
        for repository, revision in cases:
            with self.subTest(repository=repository, revision=revision):
                # The HTTP fixture's signed packet is the independently expected claim.
                self.args.repository, self.args.revision = repository, revision if repository else None
                with self.http_fixture() as (env, output, state, _):
                    output.write_text("")
                    tools = self.root / "private-context-tools"; tools.mkdir(exist_ok=True)
                    gpg = tools / "gpg"
                    gpg.write_text("#!" + sys.executable + "\nimport pathlib,sys\nassert sys.stdin.buffer.read()\npathlib.Path(sys.argv[sys.argv.index('--output')+1]).write_text('-----BEGIN PGP SIGNATURE-----\\nsynthetic invocation fixture only\\n-----END PGP SIGNATURE-----\\n')\n")
                    gpg.chmod(0o700)
                    env.update(INPUT_SIGNED_METADATA_FILE="", INPUT_SIGNED_SIGNATURE_FILE="", INPUT_SIGNING_FINGERPRINT="b" * 40,
                               INPUT_CONTRACT_NAME="example", INPUT_CONTRACT_VERSION="1.0.0", INPUT_ZKIR_VERSION="3.1", INPUT_DESCRIPTION="Publisher claim",
                               INPUT_REPOSITORY=repository or "", INPUT_REVISION=revision or "",
                               GITHUB_REPOSITORY="owner/private-project", GITHUB_SHA="d" * 40)
                    pathlib.Path(env["GITHUB_EVENT_PATH"]).write_text(json.dumps({"repository": {"full_name": "owner/private-project", "fork": False, "private": True}}))
                    env["PATH"] = str(tools) + os.pathsep + env["PATH"]
                    result = self.invoke(env)
                    if revision and not repository:
                        self.assertNotEqual(result.returncode, 0); self.assertEqual(state["admit"], 0)
                        self.assertEqual(output.read_text(), "")
                    else:
                        self.assertEqual(result.returncode, 0, result.stderr)
                        actual = json.loads(state["raw_forwarded"])["source"]
                        self.assertEqual(actual, {"repository": repository, "revision": revision} if repository else None)
                        self.assertNotIn(b"private-project", state["raw_forwarded"])
                        self.assertNotIn(("d" * 40).encode(), state["raw_forwarded"])

    def test_total_deadline_interrupts_trickling_account_body(self):
        with self.http_fixture("trickle") as (env, output, state, _):
            env["INPUT_TIMEOUT"] = "1"
            began = time.monotonic(); result = self.invoke(env)
            self.assertLess(time.monotonic() - began, 3)
            self.assertNotEqual(result.returncode, 0); self.assertEqual(state["admit"], 0); self.assertEqual(output.read_text(), "")
            self.assertIn("deadline", result.stderr)

    def test_noncanonical_presigned_raw_is_preserved_and_supported_versions_are_exact(self):
        _, metadata, _, manifest, _ = self.prepared()
        meta, signature = self.root / "raw.json", self.root / "raw.asc"
        raw = json.dumps(metadata, indent=2).encode() + b"\n"
        meta.write_bytes(raw); signature.write_text("-----BEGIN PGP SIGNATURE-----\nfixture\n-----END PGP SIGNATURE-----")
        loaded = forge_action.load_signed(forge_client, forge_publications, self.compiler, meta, signature, self.publisher)
        self.assertEqual(loaded.raw, raw)
        for version in ["2.0", "3.2", True]:
            metadata["zkir_version"] = version; meta.write_text(json.dumps(metadata))
            with self.assertRaises(RuntimeError): forge_action.load_signed(forge_client, forge_publications, self.compiler, meta, signature, self.publisher)

    def test_signed_metadata_credential_is_rejected_before_publication(self):
        with self.http_fixture() as (env, output, state, meta):
            value = json.loads(meta.read_bytes()); value["description"] = "fk_0123456789ab_" + "a" * 43; meta.write_text(json.dumps(value))
            result = self.invoke(env); self.assertNotEqual(result.returncode, 0); self.assertEqual(state["admit"], 0)
            self.assertNotIn(value["description"], result.stdout + result.stderr + output.read_text())

    def test_presigned_existing_release_requires_exact_public_signature(self):
        with self.http_fixture("signature-different") as (env, output, state, _):
            result = self.invoke(env)
            self.assertNotEqual(result.returncode, 0)
            self.assertEqual(state["admit"], 1); self.assertEqual(state["uploads"], 0); self.assertEqual(state["commit"], 0)
            self.assertEqual(output.read_text(), "")
            self.assertIn("public publication readback differs", result.stderr)

    def test_handled_short_output_write_and_deadline_restore_existing_prefix(self):
        output = self.root / "step-output"; prefix = b"existing-field=value\n"
        receipt = {"id": "c" * 64, "state": "published", "pinned_base_url": "https://zkir.download/pinned/", "base_url": "https://zkir.download/moving/", "expected_manifest_hash": "d" * 64}
        for exception in [OSError("synthetic short write"), forge_client.ClientDeadline("synthetic deadline")]:
            with self.subTest(exception=type(exception).__name__):
                output.write_bytes(prefix)
                def partial(fd, data):
                    os.write(fd, data[:17]); raise exception
                with mock.patch.object(forge_client, "_write_all", side_effect=partial), self.assertRaises(type(exception)):
                    forge_action.write_outputs(output, receipt, "d" * 64, True)
                self.assertEqual(output.read_bytes(), prefix)

    def test_output_failure_never_truncates_replacement_file_by_path(self):
        output = self.root / "step-output"; output.write_text("original\n")
        foreign = self.root / "foreign"; foreign.write_bytes(b"foreign file must survive")
        receipt = {"id": "c" * 64, "state": "published", "pinned_base_url": "https://zkir.download/pinned/", "expected_manifest_hash": "d" * 64}
        def partial(fd, data):
            os.write(fd, data[:17]); foreign.replace(output); raise OSError("synthetic replacement fault")
        with mock.patch.object(forge_client, "_write_all", side_effect=partial), self.assertRaises(OSError):
            forge_action.write_outputs(output, receipt, "d" * 64, False)
        self.assertEqual(output.read_bytes(), b"foreign file must survive")

    def test_actual_example_handoff_precedes_secret_io_and_cleanup_handles_failure(self):
        text = (pathlib.Path(__file__).parents[1] / "docs/examples/publish-contract.yml").read_text()
        setup = text.split("      - name: Prepare temporary protected API key file\n", 1)[1].split("      - id: forge", 1)[0].split("        run: |\n", 1)[1]
        setup = "\n".join(line[10:] for line in setup.splitlines())
        cleanup_section = text.split("      - name: Remove this job's temporary credential directory\n", 1)[1].split("        run: ", 1)[1]
        cleanup = ("\n".join(line[10:] for line in cleanup_section.splitlines()[1:])
                   if cleanup_section.startswith("|") else cleanup_section.splitlines()[0])
        temporary = self.root / "runner-temp"; temporary.mkdir()
        token = "fk_0123456789ab_" + "a" * 43
        bad_output = self.root / "not-a-writable-output-file"; bad_output.mkdir()
        env = {"PATH": os.environ["PATH"], "RUNNER_TEMP": str(temporary), "FORGE_API_KEY": token, "GITHUB_OUTPUT": str(bad_output)}
        failed = subprocess.run(["bash", "-c", setup], env=env, capture_output=True, text=True, timeout=5)
        self.assertNotEqual(failed.returncode, 0); self.assertEqual(list(temporary.iterdir()), [])
        self.assertNotIn(token, failed.stdout + failed.stderr)
        output = self.root / "example-output"; output.touch(mode=0o600)
        success = subprocess.run(["bash", "-c", setup], env={**env, "GITHUB_OUTPUT": str(output)}, capture_output=True, text=True, timeout=5)
        self.assertEqual(success.returncode, 0, success.stderr)
        handles = dict(line.split("=", 1) for line in output.read_text().splitlines())
        key = pathlib.Path(handles["file"]); directory = pathlib.Path(handles["directory"])
        self.assertEqual(key.read_text(), token); self.assertEqual(stat.S_IMODE(key.stat().st_mode), 0o600)
        self.assertEqual(stat.S_IMODE(directory.stat().st_mode), 0o700)
        self.assertNotIn(token, output.read_text() + success.stdout + success.stderr)
        removed = subprocess.run(["bash", "-c", cleanup], env={"PATH": os.environ["PATH"], "KEY_DIRECTORY": str(directory)}, capture_output=True, timeout=5)
        self.assertEqual(removed.returncode, 0); self.assertFalse(directory.exists())


if __name__ == "__main__":
    unittest.main()
