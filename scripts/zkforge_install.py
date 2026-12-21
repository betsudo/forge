#!/usr/bin/env python3
"""Verified, user-local publishing-client installer. No Forge credentials needed."""
import argparse
import fcntl
import gzip
import hashlib
import io
import json
import os
from pathlib import Path, PurePosixPath
import re
import shlex
import shutil
import signal
import stat
import subprocess
import sys
import tarfile
import tempfile
import urllib.parse
import urllib.request

VERSION = "2026.12.21-beta.1"
PRIMARY = "68177A52E5E37FDCF31DAEF04BEFC05538080D6E"
REPOSITORY = "betsudo/forge"
FILES = ("zkforge.py", "scripts/forge_client.py", "scripts/forge_publications.py",
         "scripts/forge_sources.py", "README.md", "LICENSE")
ARCHIVE = "zkforge-cli-" + VERSION + ".tar.gz"
BASE = "https://github.com/" + REPOSITORY + "/releases/download/registry-cli-" + VERSION + "/"
MAX_ARCHIVE = 5 * 1024 * 1024
MAX_CONTENT = 3 * 1024 * 1024
PUBLIC_KEY = "__FORGE_PUBLIC_KEY__"


def digest(raw):
    return hashlib.sha256(raw).hexdigest()


def pairs(items):
    result = {}
    for key, value in items:
        if key in result:
            raise ValueError("duplicate manifest field")
        result[key] = value
    return result


class HTTPSOnly(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, url):
        parsed = urllib.parse.urlsplit(url)
        # GitHub release assets redirect to its public asset CDN. No credentials.
        if parsed.scheme != "https" or parsed.hostname not in {"github.com", "release-assets.githubusercontent.com", "objects.githubusercontent.com"} or parsed.username or parsed.password or parsed.port not in {None, 443}:
            raise RuntimeError("unexpected release redirect")
        return super().redirect_request(req, fp, code, msg, headers, url)


def fetch(name, limit):
    request = urllib.request.Request(BASE + name, headers={"User-Agent": "zkforge-installer/1"})
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), HTTPSOnly())
    with opener.open(request, timeout=20) as response:
        raw = response.read(limit + 1)
    if len(raw) > limit:
        raise RuntimeError("release asset exceeds limit")
    return raw


def verify_signature(work, sums, signature, public_key=PUBLIC_KEY):
    home = work / "gnupg"
    home.mkdir(mode=0o700)
    (work / "release-key.asc").write_text(public_key)
    (work / "SHA256SUMS").write_bytes(sums)
    (work / "SHA256SUMS.asc").write_bytes(signature)
    base = ["gpg", "--no-options", "--homedir", str(home), "--batch", "--no-tty", "--no-auto-key-retrieve", "--no-autostart"]
    environment = {"PATH": os.environ.get("PATH", ""), "HOME": str(home), "LANG": "C"}
    imported = subprocess.run(base + ["--import", str(work / "release-key.asc")], capture_output=True, timeout=20, env=environment)
    if imported.returncode:
        raise RuntimeError("cannot load pinned release verification key")
    verified = subprocess.run(base + ["--status-fd", "1", "--verify", str(work / "SHA256SUMS.asc"), str(work / "SHA256SUMS")], capture_output=True, timeout=20, env=environment)
    lines = verified.stdout.decode("ascii", "replace").splitlines()
    bad = {"BADSIG", "ERRSIG", "EXPSIG", "EXPKEYSIG", "REVKEYSIG", "KEYREVOKED", "KEYEXPIRED", "SIGEXPIRED"}
    valid = []
    for line in lines:
        fields = line.split()
        if fields[:1] != ["[GNUPG:]"]:
            continue
        if len(fields) > 1 and fields[1] in bad:
            raise RuntimeError("release signature is invalid, revoked or expired")
        if len(fields) >= 11 and fields[1] == "VALIDSIG":
            valid.append(fields[-1] if len(fields) >= 12 else fields[2])
    if verified.returncode or valid != [PRIMARY]:
        raise RuntimeError("release signature does not match pinned maintainer")


def unpack(archive, source_raw, sums):
    expected = {}
    for line in sums.decode("ascii").splitlines():
        match = re.fullmatch(r"([0-9a-f]{64})  ([A-Za-z0-9.\-]+)", line)
        if not match or match[2] in expected:
            raise RuntimeError("invalid signed checksums")
        expected[match[2]] = match[1]
    if expected != {ARCHIVE: digest(archive), "source.json": digest(source_raw)}:
        raise RuntimeError("release checksum mismatch")
    source = json.loads(source_raw, object_pairs_hook=pairs)
    if not isinstance(source, dict) or set(source) != {"schema", "version", "repository", "source_commit", "files"} or source["schema"] != "forge.cli.release/v1" or source["version"] != VERSION or source["repository"] != REPOSITORY or not isinstance(source["source_commit"], str) or not re.fullmatch(r"[0-9a-f]{40}", source["source_commit"]):
        raise RuntimeError("invalid release provenance")
    rows = source["files"]
    if not isinstance(rows, list) or len(rows) != len(FILES):
        raise RuntimeError("invalid release inventory")
    inventory = {}
    for row in rows:
        if not isinstance(row, dict) or set(row) != {"path", "sha256", "bytes"} or row["path"] not in FILES or row["path"] in inventory or not isinstance(row["sha256"], str) or not re.fullmatch(r"[0-9a-f]{64}", row["sha256"]) or type(row["bytes"]) is not int or not 0 < row["bytes"] <= 1024 * 1024:
            raise RuntimeError("invalid release inventory member")
        inventory[row["path"]] = row
    if len(archive) > MAX_ARCHIVE:
        raise RuntimeError("archive exceeds limit")
    with gzip.GzipFile(fileobj=io.BytesIO(archive)) as stream:
        expanded = stream.read(MAX_CONTENT + 1)
    if len(expanded) > MAX_CONTENT:
        raise RuntimeError("expanded archive exceeds limit")
    content = {}
    with tarfile.open(fileobj=io.BytesIO(expanded), mode="r:") as tar:
        for member in tar:
            name = member.name
            path = PurePosixPath(name)
            if not member.isfile() or member.pax_headers or path.is_absolute() or ".." in path.parts or name != "zkforge-cli/" + str(path.relative_to("zkforge-cli")) or member.size > 1024 * 1024:
                raise RuntimeError("unsafe archive member")
            relative = str(path.relative_to("zkforge-cli"))
            if relative not in (*FILES, "source.json") or relative in content:
                raise RuntimeError("unexpected archive member")
            content[relative] = tar.extractfile(member).read(1024 * 1024 + 1)
            if len(content) > len(FILES) + 1:
                raise RuntimeError("too many archive members")
    if set(content) != set(FILES) | {"source.json"} or content["source.json"] != source_raw:
        raise RuntimeError("archive inventory mismatch")
    for name, row in inventory.items():
        if len(content[name]) != row["bytes"] or digest(content[name]) != row["sha256"]:
            raise RuntimeError("archive member integrity mismatch")
    return content


def private_dir(path, private=True):
    """Reject symlink components; only create directories inside owned parents."""
    if not path.is_absolute() or ".." in path.parts:
        raise RuntimeError("installation paths must be absolute without ..")
    for current in reversed([path, *path.parents]):
        if current.exists() or current.is_symlink():
            info = current.lstat()
            if not stat.S_ISDIR(info.st_mode) or current.is_symlink():
                raise RuntimeError("installation path contains a symlink or nondirectory")
        else:
            parent = current.parent.stat()
            if parent.st_uid != os.getuid() or parent.st_mode & 0o022:
                raise RuntimeError("cannot create installation inside an unowned or writable parent")
            current.mkdir(mode=0o700)
    info = path.stat()
    if info.st_uid != os.getuid() or info.st_mode & (0o077 if private else 0o022):
        raise RuntimeError("installation directory has unsafe owner or permissions")


def owned_file(path, expected, mode=None):
    info = path.lstat()
    if not stat.S_ISREG(info.st_mode) or info.st_uid != os.getuid() or info.st_mode & 0o022 or info.st_size != len(expected) or path.read_bytes() != expected:
        raise RuntimeError("foreign or modified installation file: " + str(path))
    if mode is not None and stat.S_IMODE(info.st_mode) != mode:
        raise RuntimeError("modified installation file permissions: " + str(path))


def install(content, archive_sha, prefix, bin_dir):
    private_dir(prefix)
    private_dir(bin_dir, private=False)
    lockfd = os.open(prefix / ".install.lock", os.O_CREAT | os.O_RDWR | os.O_NOFOLLOW, 0o600)
    stage = None
    try:
        info = os.fstat(lockfd)
        if not stat.S_ISREG(info.st_mode) or info.st_uid != os.getuid() or info.st_mode & 0o077:
            raise RuntimeError("unsafe installation lock")
        fcntl.flock(lockfd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        marker = prefix / "owner.json"
        marker_raw = (json.dumps({"schema": 1, "tool": "zkforge-cli", "prefix": str(prefix), "bin_dir": str(bin_dir)}, sort_keys=True) + "\n").encode()
        if marker.exists() or marker.is_symlink():
            owned_file(marker, marker_raw)
        else:
            if set(x.name for x in prefix.iterdir()) != {".install.lock"}:
                raise RuntimeError("refusing nonempty unrecognized installation prefix")
            with marker.open("xb") as output:
                os.chmod(marker, 0o600)
                output.write(marker_raw)
        releases = prefix / "releases"
        private_dir(releases)
        version = VERSION + "-" + archive_sha
        release = releases / version
        stage = Path(tempfile.mkdtemp(prefix=".stage-", dir=releases))
        for name, raw in content.items():
            destination = stage / name
            destination.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
            with destination.open("xb") as output:
                output.write(raw)
                output.flush()
                os.fsync(output.fileno())
            destination.chmod(0o600)
        if release.exists() or release.is_symlink():
            private_dir(release)
            existing = {str(p.relative_to(release)) for p in release.rglob("*") if not p.is_dir()}
            if existing != set(content):
                raise RuntimeError("modified installed release")
            for name, raw in content.items():
                owned_file(release / name, raw)
        else:
            stage.rename(release)
            stage = None
        current = prefix / "current"
        if current.exists() or current.is_symlink():
            if not current.is_symlink() or not re.fullmatch(r"releases/[A-Za-z0-9.\-]+-[0-9a-f]{64}", os.readlink(current)):
                raise RuntimeError("refusing foreign current pointer")
        launcher = bin_dir / "zkforge"
        script = ("#!/bin/sh\n# Owned by zkforge-cli installer.\nexec " + shlex.quote(sys.executable) + " -B " + shlex.quote(str(current / "zkforge.py")) + ' "$@"\n').encode()
        if launcher.exists() or launcher.is_symlink():
            owned_file(launcher, script, mode=0o700)
        else:
            # O_EXCL never overwrites another command. A failed creation is retained
            # for explicit recovery rather than deleting a concurrently replaced name.
            with launcher.open("xb") as output:
                launcher.chmod(0o700)
                output.write(script)
                output.flush()
                os.fsync(output.fileno())
        owned_file(launcher, script, mode=0o700)
        pointer = prefix / (".current-" + os.urandom(8).hex())
        try:
            pointer.symlink_to("releases/" + version)
            os.replace(pointer, current)
        finally:
            if pointer.is_symlink():
                pointer.unlink()
        return launcher
    finally:
        if stage is not None:
            shutil.rmtree(stage)
        os.close(lockfd)  # Persistent lock name prevents an unlink/recreate ABA race.


def main():
    parser = argparse.ArgumentParser(description="Install the signed Forge publishing CLI for this user.")
    parser.add_argument("--prefix", type=Path, default=Path.home() / ".local/share/zkir-download")
    parser.add_argument("--bin-dir", type=Path, default=Path.home() / ".local/bin")
    parser.add_argument("--install-deps", action="store_true", help=argparse.SUPPRESS)
    args = parser.parse_args()
    if sys.version_info < (3, 11) or not shutil.which("gpg"):
        parser.error("Python 3.11+ and GPG are required")
    # Entire transaction, including downloads and subprocesses, has a wall deadline.
    def interrupted(signum, frame):
        raise RuntimeError("installation interrupted; owned files may remain; rerun only after inspection")
    signal.signal(signal.SIGALRM, interrupted)
    signal.signal(signal.SIGTERM, interrupted)
    signal.alarm(240)
    try:
        with tempfile.TemporaryDirectory(prefix="zkforge-verify-") as directory:
            work = Path(directory)
            sums = fetch("SHA256SUMS", 4096)
            signature = fetch("SHA256SUMS.asc", 16384)
            verify_signature(work, sums, signature)
            source = fetch("source.json", 16384)
            archive = fetch(ARCHIVE, MAX_ARCHIVE)
            content = unpack(archive, source, sums)
            launcher = install(content, digest(archive), args.prefix.absolute(), args.bin_dir.absolute())
        print("Installed zkforge " + VERSION + " at " + str(launcher))
        print("Run: " + shlex.quote(str(launcher)) + " --help")
        if str(launcher.parent) not in os.environ.get("PATH", "").split(os.pathsep):
            print("Add to this shell: export PATH=" + shlex.quote(str(launcher.parent)) + ':"$PATH"')
        return 0
    except (Exception, KeyboardInterrupt) as error:
        print("Install failed: " + str(error) + ". No credentials changed; inspect the prefix before retrying.", file=sys.stderr)
        return 1
    finally:
        signal.alarm(0)


if __name__ == "__main__":
    sys.exit(main())
