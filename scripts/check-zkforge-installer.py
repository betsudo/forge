#!/usr/bin/env python3
"""Offline distribution, trust and private installation acceptance controls."""
import fcntl
import importlib.util
import io
import json
import os
from pathlib import Path
import shlex
import shutil
import subprocess
import sys
import tarfile
import tempfile
import unittest
from unittest import mock
import gzip

import zkforge_install as installer

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("packager", ROOT / "scripts/package-zkforge-cli.py")
packager = importlib.util.module_from_spec(spec)
spec.loader.exec_module(packager)


class InstallerTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory(prefix="zkforge-installer-fixture-")
        cls.root = Path(cls.tmp.name).resolve()
        cls.assets = cls.root / "assets"
        packager.package("HEAD", cls.assets)
        cls.archive = (cls.assets / installer.ARCHIVE).read_bytes()
        cls.source = (cls.assets / "source.json").read_bytes()
        cls.sums = (cls.assets / "SHA256SUMS").read_bytes()
        cls.content = installer.unpack(cls.archive, cls.source, cls.sums)
        cls.home = cls.root / "signer"
        cls.home.mkdir(mode=0o700)
        cls.gpg = ["gpg", "--no-options", "--homedir", str(cls.home), "--batch", "--no-tty", "--pinentry-mode", "loopback", "--passphrase", ""]
        subprocess.run(cls.gpg + ["--quick-generate-key", "Forge installer synthetic fixture <fixture@example.invalid>", "ed25519", "sign", "1d"], check=True, capture_output=True, timeout=30)
        listed = subprocess.check_output(cls.gpg + ["--with-colons", "--list-keys"], stderr=subprocess.DEVNULL, text=True)
        cls.fingerprint = next(line.split(":")[9] for line in listed.splitlines() if line.startswith("fpr:"))
        cls.key = subprocess.check_output(cls.gpg + ["--armor", "--export", cls.fingerprint], text=True)
        subprocess.run(cls.gpg + ["--armor", "--detach-sign", str(cls.assets / "SHA256SUMS")], check=True, capture_output=True, timeout=20)
        cls.signature = (cls.assets / "SHA256SUMS.asc").read_bytes()

    @classmethod
    def tearDownClass(cls):
        # Synthetic keyring only; never consult or modify the user's keyring.
        subprocess.run(["gpgconf", "--homedir", str(cls.home), "--kill", "gpg-agent"], capture_output=True, timeout=10)
        cls.tmp.cleanup()

    def area(self):
        return Path(tempfile.mkdtemp(dir=self.root)).resolve()

    def install(self, area):
        return installer.install(self.content, installer.digest(self.archive), area / "prefix", area / "bin")

    def test_real_signature_pinned_primary_and_tamper(self):
        with mock.patch.object(installer, "PRIMARY", self.fingerprint):
            installer.verify_signature(self.area(), self.sums, self.signature, self.key)
            with self.assertRaises(RuntimeError):
                installer.verify_signature(self.area(), self.sums + b"altered", self.signature, self.key)
        with self.assertRaises(RuntimeError):
            installer.verify_signature(self.area(), self.sums, self.signature, self.key)

    def test_revoked_or_expired_status_cannot_pass_validsig(self):
        for bad in ["REVKEYSIG", "EXPKEYSIG", "KEYEXPIRED", "BADSIG"]:
            status = f"[GNUPG:] {bad} x\n[GNUPG:] VALIDSIG {installer.PRIMARY} 2026-01-01 1 0 4 0 22 8 00 {installer.PRIMARY}\n".encode()
            with mock.patch.object(installer.subprocess, "run", side_effect=[subprocess.CompletedProcess([], 0), subprocess.CompletedProcess([], 0, status)]):
                with self.assertRaises(RuntimeError):
                    installer.verify_signature(self.area(), self.sums, self.signature, self.key)

    def test_checksum_and_source_inventory_tamper(self):
        for archive, source in [(self.archive + b"x", self.source), (self.archive, self.source + b" ")]:
            with self.assertRaises(RuntimeError):
                installer.unpack(archive, source, self.sums)
        content = json.loads(self.source)
        content["files"][0]["sha256"] = "0" * 64
        altered = json.dumps(content).encode()
        sums = f"{installer.digest(self.archive)}  {installer.ARCHIVE}\n{installer.digest(altered)}  source.json\n".encode()
        with self.assertRaises(RuntimeError):
            installer.unpack(self.archive, altered, sums)

    def test_archive_paths_types_duplicates_and_size(self):
        for name, kind in [("../escape", tarfile.REGTYPE), ("zkforge-cli/zkforge.py", tarfile.SYMTYPE), ("zkforge-cli/unknown", tarfile.REGTYPE)]:
            data = io.BytesIO()
            with tarfile.open(fileobj=data, mode="w") as tar:
                item = tarfile.TarInfo(name); item.type = kind; item.linkname = "/etc/passwd"; tar.addfile(item)
            archive = gzip.compress(data.getvalue())
            sums = f"{installer.digest(archive)}  {installer.ARCHIVE}\n{installer.digest(self.source)}  source.json\n".encode()
            with self.assertRaises((RuntimeError, ValueError)):
                installer.unpack(archive, self.source, sums)
        bomb = gzip.compress(b"x" * (installer.MAX_CONTENT + 1))
        sums = f"{installer.digest(bomb)}  {installer.ARCHIVE}\n{installer.digest(self.source)}  source.json\n".encode()
        with self.assertRaises(RuntimeError):
            installer.unpack(bomb, self.source, sums)

    def test_private_install_reinstall_and_actual_command(self):
        area = self.area(); command = self.install(area)
        environment = {key: value for key, value in os.environ.items() if key != "PYTHONDONTWRITEBYTECODE"}
        result = subprocess.run([str(command), "--help"], env=environment, capture_output=True, text=True, timeout=15)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("configure", result.stdout)
        configure = subprocess.run([str(command), "configure", "--help"], env=environment, capture_output=True, text=True, timeout=15)
        self.assertIn("--api-key-env", configure.stdout)
        self.assertFalse(list((area / "prefix/current").rglob("__pycache__")))
        self.assertEqual(self.install(area), command)
        for name, raw in self.content.items():
            self.assertEqual((area / "prefix/current" / name).read_bytes(), raw)
        self.assertEqual((area / "prefix").stat().st_mode & 0o777, 0o700)

    def test_foreign_command_prefix_and_symlink_preserved(self):
        area = self.area(); (area / "bin").mkdir(mode=0o700)
        foreign = area / "bin/zkforge"; foreign.write_text("foreign")
        with self.assertRaises(RuntimeError): self.install(area)
        self.assertEqual(foreign.read_text(), "foreign")
        other = self.area(); (other / "prefix").mkdir(mode=0o700)
        (other / "prefix/user-data").write_text("keep")
        with self.assertRaises(RuntimeError): self.install(other)
        self.assertEqual((other / "prefix/user-data").read_text(), "keep")
        linked = self.area(); (linked / "prefix").symlink_to(area / "prefix")
        with self.assertRaises(RuntimeError): self.install(linked)

    def test_modified_release_and_exclusive_lock_refuse(self):
        area = self.area(); self.install(area)
        target = area / "prefix/current/zkforge.py"; target.write_text("modified")
        with self.assertRaises(RuntimeError): self.install(area)
        with (area / "prefix/.install.lock").open("r+") as lock:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            with self.assertRaises(BlockingIOError): self.install(area)

    def test_nonexecutable_managed_launcher_is_not_false_success(self):
        area = self.area(); command = self.install(area)
        before = os.readlink(area / "prefix/current")
        raw = command.read_bytes(); command.chmod(0o600)
        with self.assertRaisesRegex(RuntimeError, "permissions"):
            self.install(area)
        self.assertEqual(command.read_bytes(), raw)
        self.assertEqual(command.stat().st_mode & 0o777, 0o600)
        self.assertEqual(os.readlink(area / "prefix/current"), before)

    def test_interruption_before_pointer_preserves_previous_release(self):
        area = self.area(); self.install(area)
        before = os.readlink(area / "prefix/current")
        with mock.patch.object(installer.os, "replace", side_effect=RuntimeError("interrupted")):
            with self.assertRaises(RuntimeError): self.install(area)
        self.assertEqual(os.readlink(area / "prefix/current"), before)
        self.assertFalse(list((area / "prefix").glob(".current-*")))
        self.assertFalse(list((area / "prefix/releases").glob(".stage-*")))

    def test_reproducible_exact_git_source(self):
        output = self.area() / "other"
        packager.package("HEAD", output)
        self.assertEqual((output / installer.ARCHIVE).read_bytes(), self.archive)
        self.assertEqual((output / "source.json").read_bytes(), self.source)

    def test_bootstrap_prerequisite_opt_in_and_help(self):
        area = self.area(); bin_dir = area / "bin"; bin_dir.mkdir(mode=0o700)
        marker = area / "installed"
        python = bin_dir / "python3"
        python.write_text('#!/bin/sh\nif [ "$1" = "-c" ]; then test -f ' + shlex.quote(str(marker)) + '; else exit 0; fi\n')
        brew = bin_dir / "brew"
        brew.write_text('#!/bin/sh\nprintf "%s\\n" "$*" > ' + shlex.quote(str(marker)) + '\n')
        gpg = bin_dir / "gpg"; gpg.write_text("#!/bin/sh\nexit 0\n")
        for path in [python, brew, gpg]: path.chmod(0o700)
        env = {"PATH": str(bin_dir), "HOME": str(area)}
        script = str(ROOT / "install-zkforge.sh")
        result = subprocess.run(["/bin/sh", script], env=env, capture_output=True, text=True, timeout=10)
        self.assertNotEqual(result.returncode, 0); self.assertFalse(marker.exists())
        result = subprocess.run(["/bin/sh", script, "--help"], env=env, capture_output=True, text=True, timeout=10)
        self.assertEqual(result.returncode, 0); self.assertIn("zkir-download", result.stdout); self.assertFalse(marker.exists())
        result = subprocess.run(["/bin/sh", script, "--install-deps"], env=env, capture_output=True, text=True, timeout=10)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(marker.read_text().strip(), "install python3 gnupg")

    def test_no_http_or_arbitrary_redirect(self):
        handler = installer.HTTPSOnly()
        for url in ["http://github.com/x", "https://evil.example/x", "https://github.com:444/x", "https://user:pass@github.com/x"]:
            with self.assertRaises(RuntimeError):
                handler.redirect_request(None, None, 302, "", {}, url)


if __name__ == "__main__":
    unittest.main()
