#!/usr/bin/env python3
"""Compatibility entry point for the legacy publish/status adapter."""
import os  # retained for imported-helper race tests
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import forge_client as _client  # noqa: E402
from forge_client import (ClientDeadline, JOB_RE, LAST_JOB, MAX_SOURCE,
                          OPENER, TOKEN_RE, bounded_json, credential,
                          deadline_expired, positive_timeout, request, server_url,
                          status)  # noqa: E402,F401

NAME_RE = _client.LEGACY_NAME_RE
MAX_RESPONSE = _client.MAX_JSON


def source_bytes(path):
    """Legacy helper preserves its historical SystemExit validation contract."""
    try:
        return _client.source_bytes(path)
    except RuntimeError as error:
        raise SystemExit(str(error)) from None


def main():
    return _client.legacy_main()


if __name__ == "__main__":
    raise SystemExit(_client.run(_client.legacy_main))
