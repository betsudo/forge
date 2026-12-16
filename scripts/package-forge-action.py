#!/usr/bin/env python3
"""Build the deterministic customer Action source archive including its license."""
from __future__ import annotations

import argparse
import gzip
import io
import pathlib
import tarfile

ALLOWLIST = (
    "LICENSE",  # Unchanged non-runtime distribution notice.
    "action.yml",
    "scripts/forge_action.py",
    "scripts/forge_client.py",
    "scripts/forge_publications.py",
    "scripts/forge_sources.py",
)


def build(root, output):
    root, output = pathlib.Path(root).resolve(), pathlib.Path(output)
    payload = io.BytesIO()
    with tarfile.open(fileobj=payload, mode="w", format=tarfile.PAX_FORMAT) as archive:
        for name in ALLOWLIST:
            raw = (root / name).read_bytes()
            info = tarfile.TarInfo(name)
            info.size = len(raw)
            info.mode = 0o755 if name.endswith(".py") else 0o644
            info.mtime = 0
            info.uid = info.gid = 0
            info.uname = info.gname = ""
            archive.addfile(info, io.BytesIO(raw))
    with output.open("wb") as destination:
        with gzip.GzipFile(filename="", mode="wb", fileobj=destination, mtime=0, compresslevel=9) as compressed:
            compressed.write(payload.getvalue())


def members(path):
    with tarfile.open(path, "r:gz") as archive:
        return [item.name for item in archive.getmembers()]


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("output", type=pathlib.Path)
    parser.add_argument("--root", type=pathlib.Path, default=pathlib.Path(__file__).parents[1])
    args = parser.parse_args()
    build(args.root, args.output)


if __name__ == "__main__":
    main()
