#!/usr/bin/env python3
"""Detect Forge-shaped credentials in tracked regular files without printing values."""
import re
import subprocess
import sys
from pathlib import Path

PATTERN = re.compile(rb"fk_[0-9a-f]{12}_[A-Za-z0-9_-]{43}")


def locations(data):
    return [data.count(b"\n", 0, match.start()) + 1 for match in PATTERN.finditer(data)]


def main():
    names = subprocess.check_output(["git", "ls-files", "-z"]).split(b"\0")
    findings = []
    for name in names:
        if not name:
            continue
        path = Path(name.decode())
        if path.is_file() and not path.is_symlink():
            findings.extend((str(path), line) for line in locations(path.read_bytes()))
    for path, line in findings:
        print(f"Forge-shaped credential detected: {path}:{line}", file=sys.stderr)
    if findings:
        return 1
    print("Forge credential-pattern scan: no matches in tracked regular files")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
