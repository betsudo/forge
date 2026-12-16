#!/usr/bin/env python3
"""Direct entry point for the Forge account source and artifact client."""
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent / "scripts"))
from forge_client import main, run  # noqa: E402

if __name__ == "__main__":
    raise SystemExit(run(main))
