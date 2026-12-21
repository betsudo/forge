#!/usr/bin/env python3
"""Build reproducible publishing-client assets from an exact Git commit."""
import argparse
import gzip
import hashlib
import io
import json
from pathlib import Path
import subprocess
import tarfile
from zkforge_install import ARCHIVE, FILES, REPOSITORY, VERSION


def package(ref, output):
    commit = subprocess.check_output(["git", "rev-parse", ref + "^{commit}"], text=True).strip()
    files = {name: subprocess.check_output(["git", "show", commit + ":" + name]) for name in FILES}
    source = {"schema": "forge.cli.release/v1", "version": VERSION, "repository": REPOSITORY,
              "source_commit": commit, "files": [{"path": name, "sha256": hashlib.sha256(raw).hexdigest(), "bytes": len(raw)} for name, raw in sorted(files.items())]}
    source_raw = (json.dumps(source, sort_keys=True, separators=(",", ":")) + "\n").encode()
    files["source.json"] = source_raw
    stream = io.BytesIO()
    with gzip.GzipFile(fileobj=stream, mode="wb", mtime=0, filename="") as zipped:
        with tarfile.open(fileobj=zipped, mode="w", format=tarfile.USTAR_FORMAT) as archive:
            for name, raw in sorted(files.items()):
                member = tarfile.TarInfo("zkforge-cli/" + name)
                member.size = len(raw)
                member.mode = 0o600
                archive.addfile(member, io.BytesIO(raw))
    archive_raw = stream.getvalue()
    output.mkdir(mode=0o700)
    for name, raw in {ARCHIVE: archive_raw, "source.json": source_raw}.items():
        (output / name).write_bytes(raw)
    sums = "".join(hashlib.sha256(raw).hexdigest() + "  " + name + "\n" for name, raw in [(ARCHIVE, archive_raw), ("source.json", source_raw)])
    (output / "SHA256SUMS").write_text(sums)
    print(json.dumps({"source_commit": commit, "archive_sha256": hashlib.sha256(archive_raw).hexdigest(), "output": str(output)}))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--ref", required=True)
    parser.add_argument("--output", required=True, type=Path)
    args = parser.parse_args()
    package(args.ref, args.output)
