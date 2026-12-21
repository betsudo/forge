#!/usr/bin/env python3
"""Standard-library client for the Forge account artifact lifecycle."""
from __future__ import annotations

import argparse
from dataclasses import dataclass
import base64
import hashlib
import ipaddress
import json
import os
import pathlib
import re
import signal
import stat
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid

MAX_SOURCE = 2 * 1024 * 1024
MAX_MEMBER = 16 * 1024 * 1024
MAX_DESCRIPTOR = 16 * 1024
MAX_JSON = 64 * 1024
TOKEN_RE = re.compile(r"fk_[A-Za-z0-9_-]{12}_[A-Za-z0-9_-]{43}")
ENV_NAME_RE = re.compile(r"[A-Za-z_][A-Za-z0-9_]{0,127}")


@dataclass(frozen=True)
class EnvironmentCredential:
    name: str

    def __post_init__(self):
        if not isinstance(self.name, str) or not ENV_NAME_RE.fullmatch(self.name) or TOKEN_RE.search(self.name):
            raise RuntimeError("invalid API key environment variable name")

OPAQUE_RE = re.compile(r"[A-Za-z0-9_-]{24}")
JOB_RE = OPAQUE_RE
NAME_RE = re.compile(r"[A-Za-z0-9][A-Za-z0-9_-]{0,63}")
LEGACY_NAME_RE = re.compile(r"[A-Za-z0-9][A-Za-z0-9._-]{0,63}")
IDEM_RE = re.compile(r"[A-Za-z0-9._:-]{16,128}")
SHA_RE = re.compile(r"[0-9a-f]{64}")
KINDS = ("source", "binary_ir", "prover", "verifier")
PROFILES = {'zkir3': {'profile': 'zkir3-3a7ae036/zkir-3.0.0-rc.1/transient-2.1.0/base-1.0.0/serialize-1.1.0/proofs-0.7.1/circuits-6.1.0/stdlib-1.1.0/curves-0.2.0/ir-source-v3-generic/forge-recipe-v1', 'format': 'midnight-zkir-v3-json', 'minor': 0, 'source_revision': '3a7ae0361d03e6eed4fc91e31f6600f334f605d5', 'ledger_revision': '3a7ae0361d03e6eed4fc91e31f6600f334f605d5', 'verifier_tag': 'verifier-key[v6]'}, 'zkir31': {'profile': 'zkir31-e82d81d2/zkir-3.1.0-rc.1/transient-3.0.0/base-1.1.0/serialize-1.2.0/proofs-0.8.2/circuits-7.2.4/stdlib-2.3.5/curves-0.3.1/ir-source-v3-generic/forge-recipe-v1', 'format': 'midnight-zkir-v3.1-json', 'minor': 1, 'source_revision': 'e82d81d25aabcc5f5092e2bd559083487f577914', 'ledger_revision': '9a8777c4d035fc7f38ae286bcf5f8656668efd9f', 'verifier_tag': 'verifier-key[v7]'}}
DEFAULT_CONFIG = pathlib.Path.home() / ".config" / "zkir-download" / "account.json"


def emit(value, stream=None):
    print(TOKEN_RE.sub("[REDACTED]", json.dumps(value, sort_keys=True)), file=stream or sys.stdout)


class SafeParser(argparse.ArgumentParser):
    def _print_message(self, message, file=None):
        super()._print_message(TOKEN_RE.sub("[REDACTED]", message) if message else message, file)



class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl): return None


OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect())
LAST_JOB = None


class ClientDeadline(RuntimeError): pass


def deadline_expired(*_): raise ClientDeadline("client deadline exceeded; server outcome may be unknown")


def _file_version(info):
    return (info.st_dev, info.st_ino, info.st_size, info.st_mtime_ns, info.st_ctime_ns)


def _read_file(path, limit, label, protected=False):
    path = pathlib.Path(path)
    try: before = path.lstat()
    except OSError as error: raise RuntimeError(f"{label} is unavailable") from error
    def acceptable(info):
        return stat.S_ISREG(info.st_mode) and info.st_size <= limit and (not protected or info.st_uid == os.getuid() and not info.st_mode & 0o077)
    if before.st_size > limit: raise RuntimeError(f"{label} is too large")
    if not acceptable(before): raise RuntimeError(f"{label} must be a current-owner regular nonsymlink file with mode 0600" if protected else "ZKIR must be a regular nonsymlink file no larger than 2 MiB")
    flags = os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_NONBLOCK", 0)
    try: fd = os.open(path, flags)
    except OSError as error: raise RuntimeError(f"{label} changed or is unreadable") from error
    try:
        opened = os.fstat(fd)
        if not acceptable(opened) or _file_version(opened) != _file_version(before): raise RuntimeError(f"{label} changed while opening")
        chunks, remaining = [], opened.st_size
        while remaining:
            chunk = os.read(fd, min(65536, remaining))
            if not chunk: raise RuntimeError(f"{label} changed while reading")
            chunks.append(chunk); remaining -= len(chunk)
        if opened.st_size < limit and os.read(fd, 1): raise RuntimeError(f"{label} changed while reading")
        final = os.fstat(fd)
        try: current = path.lstat()
        except OSError as error: raise RuntimeError(f"{label} changed while reading") from error
        if not acceptable(final) or not acceptable(current) or _file_version(final) != _file_version(opened) or _file_version(current) != _file_version(opened): raise RuntimeError(f"{label} changed while reading")
        return b"".join(chunks)
    finally: os.close(fd)


def _read_protected(path, limit, label): return _read_file(path, limit, label, True)


def credential(path):
    if isinstance(path, EnvironmentCredential):
        value = os.environ.get(path.name)
        if value is None: raise RuntimeError("API key environment variable is not set")
        if len(value) > 512 or not value.isascii() or not TOKEN_RE.fullmatch(value.strip()):
            raise RuntimeError("API key environment variable does not contain a valid Forge key")
        return value.strip()
    value = _read_protected(pathlib.Path(path), 512, "API key file").strip()
    try: text = value.decode("ascii")
    except UnicodeDecodeError: raise RuntimeError("invalid Forge API key file") from None
    if not TOKEN_RE.fullmatch(text): raise RuntimeError("invalid Forge API key file")
    return text


def source_bytes(path): return _read_file(path, MAX_SOURCE, "ZKIR")


def server_url(value):
    try:
        parsed = urllib.parse.urlsplit(value)
        port = parsed.port  # Eagerly reject nonnumeric and out-of-range ports.
    except (TypeError, ValueError):
        raise argparse.ArgumentTypeError("server must be an HTTP(S) origin with a valid port") from None
    if parsed.scheme not in ("http", "https") or not parsed.hostname or parsed.username or parsed.password or parsed.query or parsed.fragment or parsed.path not in ("", "/"):
        raise argparse.ArgumentTypeError("server must be an HTTP(S) origin")
    if parsed.netloc.endswith(":") or port == 0:
        raise argparse.ArgumentTypeError("server must use a port between 1 and 65535")
    if parsed.scheme == "http":
        try: loopback = ipaddress.ip_address(parsed.hostname).is_loopback
        except ValueError: loopback = parsed.hostname == "localhost"
        if not loopback: raise argparse.ArgumentTypeError("cleartext server must be loopback")
    return value.rstrip("/")


def positive_timeout(value):
    try: result = float(value)
    except ValueError: raise argparse.ArgumentTypeError("timeout must be a number") from None
    if not 0 < result <= 86400 or result != result: raise argparse.ArgumentTypeError("timeout must be greater than 0 and at most 86400 seconds")
    return result


def _check_headers(response):
    if sum(len(str(key)) + len(str(value)) + 4 for key, value in response.headers.items()) > 16 * 1024:
        response.close(); raise RuntimeError("server response headers are too large")


def _content_length(headers, cap):
    raw = headers.get("Content-Length")
    if raw is None: return None
    try: value = int(raw)
    except ValueError: raise RuntimeError("server returned invalid content length") from None
    if value < 0 or value > cap: raise RuntimeError("server response is too large")
    return value


def _read_response(response, cap):
    expected = _content_length(response.headers, cap)
    body = response.read(cap + 1)
    if len(body) > cap: raise RuntimeError("server response is too large")
    if expected is not None and len(body) != expected: raise RuntimeError("server response was truncated")
    return body


def bounded_json(response, cap=MAX_JSON):
    if response.headers.get_content_type() != "application/json": raise RuntimeError("server returned non-JSON response")
    body = _read_response(response, cap)
    try: value = json.loads(body)
    except (UnicodeDecodeError, json.JSONDecodeError): raise RuntimeError("server returned invalid JSON") from None
    if not isinstance(value, dict): raise RuntimeError("server returned invalid JSON")
    return value


def _open(server, key, path, method="GET", body=None, headers=None, timeout=30):
    url = server + "/" + path.lstrip("/")
    request = urllib.request.Request(url, data=body, method=method, headers={"Authorization": "Bearer " + key, "User-Agent": "zkforge-cli/1", **(headers or {})})
    try:
        cap = 120 if method == "POST" and (path.endswith("/complete") or path.endswith("/commit")) else 30
        response = OPENER.open(request, timeout=min(timeout, cap)); _check_headers(response); return response
    except urllib.error.HTTPError as error:
        if 300 <= error.code < 400:
            error.close(); raise RuntimeError(f"server redirect rejected ({error.code})") from None
        try:
            _check_headers(error)
            detail = bounded_json(error); code = detail.get("error", "http_error")
            if not isinstance(code, str) or not re.fullmatch(r"[a-z][a-z0-9_]{0,63}", code): code = "http_error"
        except ClientDeadline: raise
        except Exception: code = "http_error"
        finally: error.close()
        raise RuntimeError(f"server rejected request ({error.code}): {code}") from None
    except urllib.error.URLError: raise RuntimeError("server request failed") from None


def request(server, key, path, method="GET", body=None, headers=None, timeout=30):
    with _open(server, key, path, method, body, headers, timeout) as response: return bounded_json(response)


def _write_all(fd, data):
    view = memoryview(data)
    while view:
        written = os.write(fd, view)
        if written <= 0: raise RuntimeError("file write failed")
        view = view[written:]


def _sha(value): return isinstance(value, str) and SHA_RE.fullmatch(value) is not None

def _opaque(value): return isinstance(value, str) and OPAQUE_RE.fullmatch(value) is not None


def source_profile(raw, asserted=None):
    def unique(pairs):
        value = {}
        for key, item in pairs:
            if key in value: raise ValueError("duplicate ZKIR field")
            value[key] = item
        return value
    try:
        value = json.loads(raw, object_pairs_hook=unique)
        version = value["version"]
        if set(version) != {"major", "minor"} or type(version["major"]) is not int or type(version["minor"]) is not int or version["major"] != 3 or version["minor"] not in (0, 1): raise ValueError("unsupported ZKIR version")
        selected = "zkir3" if version["minor"] == 0 else "zkir31"
        if asserted is not None and asserted != selected: raise ValueError("ZKIR version/profile mismatch")
        return selected
    except (ValueError, KeyError, TypeError, UnicodeDecodeError) as error:
        raise RuntimeError("unsupported ZKIR input; only pinned JSON3.0 and JSON3.1 are supported") from error


def validate_source(value):
    if not isinstance(value, dict) or not _opaque(value.get("id")) or not isinstance(value.get("name"), str) or not NAME_RE.fullmatch(value["name"]) or value.get("requested_selector") not in PROFILES: raise RuntimeError("server returned invalid source metadata")
    if not _sha(value.get("raw_sha256")) or not isinstance(value.get("raw_bytes"), int) or isinstance(value.get("raw_bytes"), bool) or not 0 <= value["raw_bytes"] <= MAX_SOURCE: raise RuntimeError("server returned invalid source metadata")
    if value.get("state") not in ("accepted", "importing", "imported", "failed", "unknown") or not isinstance(value.get("stage"), str) or not isinstance(value.get("materialized"), bool) or not isinstance(value.get("artifacts"), list): raise RuntimeError("server returned invalid source metadata")
    observed = value.get("observed_profile")
    expected_profile = PROFILES[value["requested_selector"]]["profile"]
    for field in ("native_bundle_id", "derivation_id", "artifact_set_id"):
        if value.get(field) is not None and not _sha(value[field]): raise RuntimeError("server returned invalid source metadata")
    if observed is not None and observed != expected_profile: raise RuntimeError("server returned an unsupported observed profile")
    if not value["materialized"]:
        if observed is not None or value.get("derivation_id") is not None or value.get("artifact_set_id") is not None or value["artifacts"] != []: raise RuntimeError("server returned inconsistent cold source metadata")
    else:
        if observed != expected_profile or not _sha(value.get("native_bundle_id")) or not _sha(value.get("derivation_id")) or not _sha(value.get("artifact_set_id")): raise RuntimeError("server returned incomplete materialized source metadata")
        _validate_member_list(value["artifacts"], ("binary_ir", "prover", "verifier"))
    return value


def _validate_member_list(items, kinds):
    if not isinstance(items, list) or len(items) != len(kinds): raise RuntimeError("server returned invalid artifact metadata")
    mapped = {}
    for item in items:
        if not isinstance(item, dict) or item.get("kind") not in kinds or item["kind"] in mapped or not _sha(item.get("sha256")) or not isinstance(item.get("bytes"), int) or isinstance(item.get("bytes"), bool) or not 0 <= item["bytes"] <= MAX_MEMBER: raise RuntimeError("server returned invalid artifact metadata")
        mapped[item["kind"]] = item
    if set(mapped) != set(kinds): raise RuntimeError("server returned incomplete artifact metadata")
    return mapped


def validate_receipt(value):
    if not isinstance(value, dict) or not all(_sha(value.get(field)) for field in ("bundle_id", "derivation_id", "artifact_set_id", "descriptor_sha256")): raise RuntimeError("server returned invalid publication receipt")
    members = value.get("members")
    if not isinstance(members, dict) or set(members) != set(KINDS): raise RuntimeError("server returned invalid publication receipt")
    for kind, item in members.items():
        if not isinstance(item, dict) or set(item) != {"sha256", "bytes"} or not _sha(item.get("sha256")) or not isinstance(item.get("bytes"), int) or isinstance(item.get("bytes"), bool) or not 0 <= item["bytes"] <= MAX_MEMBER: raise RuntimeError("server returned invalid publication receipt")
    return value


def validate_job(value, require_receipt=True):
    if not isinstance(value, dict) or not _opaque(value.get("id")) or value.get("state") not in ("accepted", "running", "published", "failed", "unknown") or not isinstance(value.get("stage"), str): raise RuntimeError("server returned an invalid job")
    if require_receipt and value["state"] == "published": validate_receipt(value.get("receipt"))
    elif require_receipt and value.get("receipt") is not None: raise RuntimeError("server returned a receipt for an unpublished job")
    return value


def validate_descriptor(data, receipt):
    if len(data) > MAX_DESCRIPTOR or hashlib.sha256(data).hexdigest() != receipt["descriptor_sha256"]: raise RuntimeError("descriptor integrity check failed")
    try: descriptor = json.loads(data)
    except (UnicodeDecodeError, json.JSONDecodeError): raise RuntimeError("server returned invalid descriptor") from None
    if not isinstance(descriptor, dict): raise RuntimeError("server returned incompatible descriptor")
    spec = next((p for p in PROFILES.values() if descriptor.get("input_format") == p["format"]), None)
    if spec is None: raise RuntimeError("unsupported ZKIR descriptor")
    serialization = {"binary_ir": "ir-source[v3-generic]", "prover_key": "prover-key[v7](ir-source[v3-generic])", "verifier_key": spec["verifier_tag"]}
    version = descriptor.get("input_version")
    if descriptor.get("schema") != 1 or version != {"major": 3, "minor": spec["minor"]} or any(type(version.get(k)) is not int for k in ("major", "minor")) or descriptor.get("materialized") is not True or descriptor.get("serialization") != serialization or descriptor.get("keygen_recipe") != "library-keygen/default-options/no-rng": raise RuntimeError("server returned incompatible descriptor")
    record = descriptor.get("record")
    if not isinstance(record, dict) or record.get("schema") != 1 or record.get("profile") != spec["profile"] or record.get("ledger_revision") != spec["ledger_revision"] or not _sha(record.get("build_fingerprint")) or not _sha(record.get("parameter_digest")) or not isinstance(record.get("k"), int) or isinstance(record.get("k"), bool) or not 1 <= record["k"] <= 2**53 - 1 or record.get("generation_ms") is not None or record.get("format") != spec["format"]: raise RuntimeError("server returned incompatible descriptor recipe")
    worker = record.get("worker")
    if not isinstance(worker, dict) or set(worker) != {"profile", "source_revision", "build_fingerprint", "executable_sha256"} or worker["profile"] != spec["profile"] or worker["source_revision"] != spec["source_revision"] or not _sha(worker["build_fingerprint"]) or not _sha(worker["executable_sha256"]): raise RuntimeError("server returned incompatible worker provenance")
    if [record.get("bundle_id"), record.get("derivation_id"), record.get("artifact_set_id")] != [receipt["bundle_id"], receipt["derivation_id"], receipt["artifact_set_id"]]: raise RuntimeError("descriptor tuple does not match receipt")
    source = record.get("source"); artifacts = record.get("artifacts")
    entries = [source, *(artifacts if isinstance(artifacts, list) else [])]
    if len(entries) != 4: raise RuntimeError("descriptor member metadata is incomplete")
    seen = set()
    for item in entries:
        if not isinstance(item, dict) or item.get("kind") not in KINDS or item["kind"] in seen or item.get("digest") != receipt["members"][item["kind"]]["sha256"] or item.get("size") != receipt["members"][item["kind"]]["bytes"]: raise RuntimeError("descriptor member metadata does not match receipt")
        seen.add(item["kind"])
    if seen != set(KINDS): raise RuntimeError("descriptor member metadata is incomplete")
    return descriptor


def registry_set(value, identity=None):
    if not isinstance(value, dict) or not _sha(value.get("id")) or value.get("profile") not in PROFILES or not isinstance(value.get("name"), str) or not NAME_RE.fullmatch(value["name"]):
        raise RuntimeError("server returned invalid registry metadata")
    receipt = validate_receipt(value.get("receipt"))
    if receipt["artifact_set_id"] != value["id"] or identity is not None and value["id"] != identity:
        raise RuntimeError("server returned a different artifact set")
    return value


def publish_export(server, key, directory, timeout):
    directory = directory.absolute()
    if directory.is_symlink() or not directory.is_dir(): raise RuntimeError("export must be an existing nonsymlink directory")
    raw = _read_file(directory / "descriptor.json", MAX_DESCRIPTOR, "export descriptor")
    try:
        descriptor = json.loads(raw); record = descriptor["record"]
        name = record["name"]
        if not isinstance(name, str) or not NAME_RE.fullmatch(name): raise ValueError("name")
        entries = [record["source"], *record["artifacts"]]
        receipt = {"schema": 1, **{k: record[k] for k in ("bundle_id", "derivation_id", "artifact_set_id")}, "descriptor_sha256": hashlib.sha256(raw).hexdigest(),
                   "members": {item["kind"]: {"sha256": item["digest"], "bytes": item["size"]} for item in entries}}
        validate_receipt(receipt); validate_descriptor(raw, receipt)
        identity = lambda domain, value: hashlib.sha256((domain + "\0" + json.dumps(value, separators=(",", ":"), ensure_ascii=False)).encode()).hexdigest()
        generated = [{"kind": k, "digest": receipt["members"][k]["sha256"], "size": receipt["members"][k]["bytes"]} for k in KINDS[1:]]
        bundle = identity("midnight-zkir-forge/bundle/v1", [name, record["format"], record["source"]["digest"]])
        recipe = identity("midnight-zkir-forge/derive/v1", [record["source"]["digest"], record["profile"], record["ledger_revision"], record["build_fingerprint"], record["k"], record["parameter_digest"], descriptor["keygen_recipe"]])
        worker = {k: record["worker"][k] for k in ("profile", "source_revision", "build_fingerprint", "executable_sha256")}
        if receipt["bundle_id"] != bundle or receipt["derivation_id"] != identity("midnight-zkir-forge/derive-worker/v1", [recipe, worker]) or receipt["artifact_set_id"] != identity("midnight-zkir-forge/artifacts/v1", generated):
            raise RuntimeError("export identity hashes do not match descriptor")
    except (ValueError, KeyError, TypeError) as error: raise RuntimeError("export descriptor is invalid") from error
    source_path = directory / "zkir" / (name + ".zkir")
    if not source_path.exists() and not source_path.is_symlink(): source_path = directory / "source" / (name + ".zkir")
    paths = {"source": source_path, "binary_ir": directory / "zkir" / (name + ".bzkir"),
             "prover": directory / "keys" / (name + ".prover"), "verifier": directory / "keys" / (name + ".verifier")}
    members = {}
    for kind, path in paths.items():
        # Reject redirected subdirectories as well as symlinked member files.
        if path.parent.is_symlink(): raise RuntimeError("export subdirectories must be nonsymlink directories")
        data = _read_file(path, MAX_SOURCE if kind == "source" else MAX_MEMBER, "export " + kind)
        if len(data) != receipt["members"][kind]["bytes"] or hashlib.sha256(data).hexdigest() != receipt["members"][kind]["sha256"]:
            raise RuntimeError("export member integrity check failed: " + kind)
        if kind == "source": source_profile(data, "zkir3" if descriptor["input_version"]["minor"] == 0 else "zkir31")
        members[kind] = base64.b64encode(data).decode("ascii")
    body = json.dumps({"descriptor_b64": base64.b64encode(raw).decode("ascii"), "descriptor_sha256": receipt["descriptor_sha256"], "members": members}, separators=(",", ":")).encode()
    if len(body) > 32 * 1024 * 1024: raise RuntimeError("encoded export exceeds the 32 MiB publication limit")
    value = registry_set(request(server, key, "/v1/sets", "POST", body, {"Content-Type": "application/json", "Content-Length": str(len(body))}, timeout), receipt["artifact_set_id"])
    if value["receipt"] != receipt: raise RuntimeError("published receipt differs from the local export")
    return value


def status(server, key, job, timeout=30, require_receipt=True):
    if _sha(job):
        value = registry_set(request(server, key, f"/v1/sets/{job}", timeout=timeout), job)
        return {**value, "state": "published", "stage": "published"}
    value = validate_job(request(server, key, f"/v1/jobs/{job}", timeout=timeout).get("job"), require_receipt)
    if value.get("profile") not in PROFILES: raise RuntimeError("server returned an unsupported job profile")
    if value["id"] != job: raise RuntimeError("server returned a different job identity")
    return value


def _config_pairs(items):
    value = {}
    for key, item in items:
        if key in value: raise ValueError("duplicate config field")
        value[key] = item
    return value


def _load_config(path):
    raw = _read_protected(path, MAX_JSON, "config file")
    try: value = json.loads(raw, object_pairs_hook=_config_pairs)
    except (UnicodeDecodeError, ValueError): raise RuntimeError("config file is invalid") from None
    if not isinstance(value, dict) or type(value.get("schema")) is not int or not isinstance(value.get("server"), str):
        raise RuntimeError("config file is invalid")
    try: server = server_url(value["server"])
    except (argparse.ArgumentTypeError, TypeError): raise RuntimeError("config server origin is invalid") from None
    if value["schema"] == 1 and set(value) == {"schema", "server", "api_key_file"} and isinstance(value["api_key_file"], str):
        keyfile = pathlib.Path(value["api_key_file"])
        if not keyfile.is_absolute(): raise RuntimeError("config API key path must be absolute")
        return server, keyfile
    if value["schema"] == 2 and set(value) == {"schema", "server", "api_key_env"}:
        return server, EnvironmentCredential(value["api_key_env"])
    raise RuntimeError("config file is invalid")


def _inode(info): return (info.st_dev, info.st_ino)


def _unlink_owned(dirfd, name, identity):
    if identity is None: return False
    try: current = os.stat(name, dir_fd=dirfd, follow_symlinks=False)
    except FileNotFoundError: return False
    if not stat.S_ISREG(current.st_mode) or _inode(current) != identity: return False
    os.unlink(name, dir_fd=dirfd); return True


def configure(config, server, keyfile=None, keyenv=None):
    if (keyfile is None) == (keyenv is None): raise RuntimeError("choose exactly one API key file or environment variable")
    if keyenv is not None:
        source = EnvironmentCredential(keyenv)
        settings = {"schema": 2, "server": server, "api_key_env": source.name}
    else:
        keyfile = keyfile.absolute()
        source = keyfile
        settings = {"schema": 1, "server": server, "api_key_file": str(keyfile)}
    credential(source)
    parent = config.parent
    if parent.exists():
        info = parent.lstat()
        if parent.is_symlink() or not stat.S_ISDIR(info.st_mode) or info.st_uid != os.getuid() or info.st_mode & 0o077: raise RuntimeError("config directory must be owner-only and nonsymlink")
    else: parent.mkdir(parents=True, mode=0o700)
    data = (json.dumps(settings, sort_keys=True) + "\n").encode()
    parent_info = parent.lstat()
    dirfd = os.open(parent, os.O_RDONLY | getattr(os, "O_DIRECTORY", 0) | getattr(os, "O_NOFOLLOW", 0))
    fd = None; owned = None
    try:
        opened_parent = os.fstat(dirfd)
        if (opened_parent.st_dev, opened_parent.st_ino) != (parent_info.st_dev, parent_info.st_ino): raise RuntimeError("config directory changed while opening")
        flags = os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, "O_NOFOLLOW", 0)
        try: fd = os.open(config.name, flags, 0o600, dir_fd=dirfd)
        except FileExistsError: raise RuntimeError("config file already exists; preserve or remove it explicitly") from None
        owned = _inode(os.fstat(fd)); _write_all(fd, data); os.fsync(fd)
        current = os.stat(config.name, dir_fd=dirfd, follow_symlinks=False)
        if not stat.S_ISREG(current.st_mode) or _inode(current) != owned: raise RuntimeError("config file changed during creation")
        os.fsync(dirfd)
    except BaseException:
        if fd is not None:
            try: _unlink_owned(dirfd, config.name, owned)
            except OSError: pass
        raise
    finally:
        if fd is not None: os.close(fd)
        os.close(dirfd)
    return {**settings, "configured": True}


def _download(server, key, job_id, kind, output, timeout):
    job = status(server, key, job_id, timeout)
    if job["state"] != "published" or not isinstance(job.get("receipt"), dict): raise RuntimeError("a published job with a validated receipt is required for download")
    receipt = job["receipt"]
    route = f"/v1/sets/{job_id}" if _sha(job_id) else f"/v1/jobs/{job_id}"
    with _open(server, key, route + "/artifacts/descriptor", timeout=timeout) as response:
        if response.headers.get_content_type() != "application/json": raise RuntimeError("server returned invalid descriptor content type")
        descriptor_bytes = _read_response(response, MAX_DESCRIPTOR)
    descriptor = validate_descriptor(descriptor_bytes, receipt)
    if descriptor["record"]["profile"] != PROFILES[job["profile"]]["profile"]: raise RuntimeError("job and descriptor profiles do not match")
    expected = receipt["members"][kind]; output = output.absolute()
    if output.exists() or output.is_symlink(): raise RuntimeError("output already exists; refusing to overwrite")
    if not output.parent.is_dir() or output.parent.is_symlink(): raise RuntimeError("output directory must be an existing nonsymlink directory")
    parent_info = output.parent.lstat()
    dirfd = os.open(output.parent, os.O_RDONLY | getattr(os, "O_DIRECTORY", 0) | getattr(os, "O_NOFOLLOW", 0))
    partial_name = f".{output.name}.zkforge-part-{uuid.uuid4().hex}"
    fd = None; owned = None; complete = False
    try:
        opened_parent = os.fstat(dirfd)
        if _inode(opened_parent) != _inode(parent_info): raise RuntimeError("output directory changed while opening")
        try: os.stat(output.name, dir_fd=dirfd, follow_symlinks=False)
        except FileNotFoundError: pass
        else: raise RuntimeError("output already exists; refusing to overwrite")
        fd = os.open(partial_name, os.O_RDWR | os.O_CREAT | os.O_EXCL | getattr(os, "O_NOFOLLOW", 0), 0o600, dir_fd=dirfd)
        owned = _inode(os.fstat(fd)); digest = hashlib.sha256(); total = 0
        with _open(server, key, route + f"/artifacts/{kind}", timeout=timeout) as response:
            if response.headers.get_content_type() != "application/octet-stream": raise RuntimeError("server returned invalid artifact content type")
            length = _content_length(response.headers, MAX_MEMBER)
            if length is not None and length != expected["bytes"]: raise RuntimeError("artifact size does not match receipt")
            while total <= MAX_MEMBER:
                chunk = response.read(min(65536, MAX_MEMBER + 1 - total))
                if not chunk: break
                total += len(chunk); digest.update(chunk); _write_all(fd, chunk)
        if total != expected["bytes"] or digest.hexdigest() != expected["sha256"]: raise RuntimeError("artifact integrity check failed")
        os.fsync(fd); verified = os.fstat(fd)
        if not stat.S_ISREG(verified.st_mode) or verified.st_uid != os.getuid() or verified.st_mode & 0o077 or verified.st_size != expected["bytes"]: raise RuntimeError("download partial changed")
        os.lseek(fd, 0, os.SEEK_SET); actual = hashlib.sha256(); read = 0
        while read <= MAX_MEMBER:
            chunk = os.read(fd, min(65536, MAX_MEMBER + 1 - read))
            if not chunk: break
            read += len(chunk); actual.update(chunk)
        if read != expected["bytes"] or actual.hexdigest() != expected["sha256"] or _file_version(os.fstat(fd)) != _file_version(verified): raise RuntimeError("download partial changed")
        current_parent = output.parent.lstat()
        if not stat.S_ISDIR(current_parent.st_mode) or _inode(current_parent) != _inode(opened_parent): raise RuntimeError("output directory changed during download")
        partial = os.stat(partial_name, dir_fd=dirfd, follow_symlinks=False)
        if not stat.S_ISREG(partial.st_mode) or _inode(partial) != owned or _file_version(partial) != _file_version(verified): raise RuntimeError("download partial was replaced")
        try: os.link(partial_name, output.name, src_dir_fd=dirfd, dst_dir_fd=dirfd, follow_symlinks=False)
        except FileExistsError: raise RuntimeError("output appeared during download; refusing to overwrite") from None
        destination = os.stat(output.name, dir_fd=dirfd, follow_symlinks=False); current_fd = os.fstat(fd)
        if (not stat.S_ISREG(destination.st_mode) or _inode(destination) != owned or _inode(current_fd) != owned
                or destination.st_size != expected["bytes"] or current_fd.st_size != expected["bytes"]
                or destination.st_mtime_ns != verified.st_mtime_ns or current_fd.st_mtime_ns != verified.st_mtime_ns
                or destination.st_uid != os.getuid() or destination.st_mode & 0o077): raise RuntimeError("download destination does not match verified file")
        _unlink_owned(dirfd, partial_name, owned); os.fsync(dirfd); complete = True
    finally:
        try:
            if not complete: _unlink_owned(dirfd, output.name, owned)
            _unlink_owned(dirfd, partial_name, owned)
        finally:
            if fd is not None: os.close(fd)
            os.close(dirfd)
    return {"schema": 1, "job": job_id, "kind": kind, "sha256": expected["sha256"], "bytes": expected["bytes"], "output": str(output)}


def _common_parser(description):
    parser = SafeParser(description=description)
    parser.add_argument("--config", type=pathlib.Path, default=DEFAULT_CONFIG)
    parser.add_argument("--timeout", type=positive_timeout, default=30.0)
    return parser


def arm_deadline(timeout):
    if hasattr(signal, "SIGALRM"):
        signal.signal(signal.SIGALRM, deadline_expired)
        signal.setitimer(signal.ITIMER_REAL, timeout)


def main(argv=None):
    parser = _common_parser("Direct Forge account source and artifact client")
    sub = parser.add_subparsers(dest="command", required=True)
    cfg = sub.add_parser("configure"); cfg.add_argument("--server", required=True, type=server_url)
    credential_options = cfg.add_mutually_exclusive_group(required=True)
    credential_options.add_argument("--api-key-file", type=pathlib.Path)
    credential_options.add_argument("--api-key-env", metavar="NAME", help="read a Forge key from this environment variable")
    upload = sub.add_parser("upload"); upload.add_argument("file", type=pathlib.Path); upload.add_argument("--name", required=True); upload.add_argument("--profile", choices=tuple(PROFILES)); upload.add_argument("--idempotency-key")
    listing = sub.add_parser("list"); listing.add_argument("--limit", type=int, default=20); listing.add_argument("--cursor")
    forge = sub.add_parser("forge"); forge.add_argument("source_id"); forge.add_argument("--idempotency-key")
    pub = sub.add_parser("publish"); publication_input = pub.add_mutually_exclusive_group(required=True)
    publication_input.add_argument("--from-export", type=pathlib.Path); publication_input.add_argument("--from-compiler", type=pathlib.Path)
    pub.add_argument("--contract-name"); pub.add_argument("--contract-version"); pub.add_argument("--zkir-version", choices=("3.0","3.1")); pub.add_argument("--description")
    sources = pub.add_mutually_exclusive_group()
    sources.add_argument("--source-dir", type=pathlib.Path)
    sources.add_argument("--source-file", type=pathlib.Path, action="append")
    pub.add_argument("--source-root", type=pathlib.Path)
    pub.add_argument("--import-dir", type=pathlib.Path, action="append")
    pub.add_argument("--package-url")
    pub.add_argument("--repository"); pub.add_argument("--revision"); pub.add_argument("--signing-key")
    sub.add_parser("publications")
    abort_upload = sub.add_parser("abort-upload", help="abort an owned incomplete contract upload; retain final objects and quota reservations")
    abort_upload.add_argument("publication_id"); abort_upload.add_argument("upload_id")
    sub.add_parser("catalog")
    statp = sub.add_parser("status"); statp.add_argument("job_id")
    meta = sub.add_parser("metadata"); meta.add_argument("source_id")
    down = sub.add_parser("download"); down.add_argument("job_id"); down.add_argument("kind", choices=KINDS); down.add_argument("--output", required=True, type=pathlib.Path)
    args = parser.parse_args(argv); arm_deadline(args.timeout); config = args.config.absolute()
    if args.command == "configure": result = configure(config, args.server, args.api_key_file, args.api_key_env)
    else:
        server, keyfile = _load_config(config); key = credential(keyfile)
        args.credential_env = keyfile.name if isinstance(keyfile, EnvironmentCredential) else None
        if args.command == "publish":
            if args.from_compiler:
                import forge_publications
                result = forge_publications.publish(sys.modules[__name__], args, server, key)
            else:
                if any(getattr(args,name) is not None for name in ("contract_name","contract_version","zkir_version","description","repository","revision","signing_key","source_dir","source_file","source_root","import_dir","package_url")): parser.error("contract metadata requires --from-compiler")
                result = publish_export(server, key, args.from_export, args.timeout)
        elif args.command == "publications":
            result = request(server, key, "/v1/contracts", timeout=args.timeout)
            if not isinstance(result.get("publications"), list) or len(result["publications"])>50: raise RuntimeError("invalid publication catalog")
        elif args.command == "abort-upload":
            if not _sha(args.publication_id) or not re.fullmatch(r"[0-9a-f]{32}", args.upload_id): parser.error("provide a publication SHA-256 and its 32-character upload ID")
            result = request(server, key, f"/v1/contracts/{args.publication_id}/uploads/{args.upload_id}/abort", "POST", b"", {"Content-Length": "0"}, args.timeout)
            if result != {"schema": 1, "id": args.upload_id, "state": "aborted", "reservations_retained": True}: raise RuntimeError("invalid upload abort receipt; inspect owned state before retrying")
        elif args.command == "catalog":
            value = request(server, key, "/v1/sets", timeout=args.timeout)
            if not isinstance(value.get("sets"), list) or len(value["sets"]) > 50: raise RuntimeError("server returned invalid catalog")
            for item in value["sets"]:
                if not isinstance(item, dict) or not _sha(item.get("id")) or item.get("selector") not in PROFILES or not _sha(item.get("source_sha")): raise RuntimeError("server returned invalid catalog")
            result = value
        elif args.command == "upload":
            if not NAME_RE.fullmatch(args.name): parser.error("--name must contain only letters, digits, underscore or hyphen (maximum 64)")
            idem = args.idempotency_key or str(uuid.uuid4())
            if not IDEM_RE.fullmatch(idem): parser.error("invalid --idempotency-key")
            source = source_bytes(args.file); selected = source_profile(source, args.profile); query = urllib.parse.urlencode({"name": args.name, "profile": selected})
            value = request(server, key, "/v1/sources?" + query, "POST", source, {"Content-Type": "application/octet-stream", "Content-Length": str(len(source)), "Idempotency-Key": idem}, args.timeout)
            observed = validate_source(value.get("source"))
            if observed["raw_sha256"] != hashlib.sha256(source).hexdigest() or observed["raw_bytes"] != len(source) or observed["name"] != args.name or observed["requested_selector"] != selected: raise RuntimeError("server returned a different source identity")
            result = {"schema": 1, "idempotency_key": idem, "source": observed}
        elif args.command == "list":
            if not 1 <= args.limit <= 50: parser.error("--limit must be between 1 and 50")
            if args.cursor is not None and not _opaque(args.cursor): parser.error("--cursor must be an opaque 24-character source ID")
            query = {"limit": str(args.limit)}
            if args.cursor: query["cursor"] = args.cursor
            value = request(server, key, "/v1/sources?" + urllib.parse.urlencode(query), timeout=args.timeout)
            if not isinstance(value.get("sources"), list) or value.get("next_cursor") is not None and not _opaque(value["next_cursor"]): raise RuntimeError("server returned invalid source catalog")
            result = {"schema": 1, "sources": [validate_source(item) for item in value["sources"]], "next_cursor": value.get("next_cursor")}
        elif args.command == "forge":
            if not _opaque(args.source_id): parser.error("source ID must be an opaque 24-character ID")
            idem = args.idempotency_key or str(uuid.uuid4())
            if not IDEM_RE.fullmatch(idem): parser.error("invalid --idempotency-key")
            source = validate_source(request(server, key, f"/v1/sources/{args.source_id}", timeout=args.timeout).get("source"))
            if source["id"] != args.source_id: raise RuntimeError("server returned a different source identity")
            body = json.dumps({"generation": source["requested_selector"], "publication": "worker"}, separators=(",", ":")).encode()
            value = request(server, key, f"/v1/sources/{args.source_id}/forges", "POST", body, {"Content-Type": "application/json", "Content-Length": str(len(body)), "Idempotency-Key": idem}, args.timeout)
            result = {"schema": 1, "idempotency_key": idem, "job": validate_job(value.get("job"), False)}
        elif args.command == "status":
            if not (_opaque(args.job_id) or _sha(args.job_id)): parser.error("ID must be a local job ID or a 64-character artifact set hash")
            result = {"schema": 1, "job": status(server, key, args.job_id, args.timeout)}
        elif args.command == "metadata":
            if _sha(args.source_id): result = registry_set(request(server, key, f"/v1/sets/{args.source_id}", timeout=args.timeout), args.source_id)
            else:
                if not _opaque(args.source_id): parser.error("ID must be a source ID or artifact set hash")
                value = request(server, key, f"/v1/sources/{args.source_id}", timeout=args.timeout)
                observed = validate_source(value.get("source"))
                if observed["id"] != args.source_id: raise RuntimeError("server returned a different source identity")
                result = {"schema": 1, "source": observed}
        else:
            if not (_opaque(args.job_id) or _sha(args.job_id)): parser.error("ID must be a local job ID or a 64-character artifact set hash")
            result = _download(server, key, args.job_id, args.kind, args.output, args.timeout)
    emit(result); return 0


def legacy_main(argv=None):
    global LAST_JOB
    parser = SafeParser(description="Truthful HTTP adapter for Forge publication; not a native zkir-forge command.")
    sub = parser.add_subparsers(dest="command", required=True)
    for name in ("publish", "status"):
        child = sub.add_parser(name); child.add_argument("--server", required=True, type=server_url); child.add_argument("--api-key-file", required=True, type=pathlib.Path)
        if name == "publish":
            child.add_argument("--zkir", required=True, type=pathlib.Path); child.add_argument("--name", required=True); child.add_argument("--profile", choices=tuple(PROFILES)); child.add_argument("--idempotency-key"); child.add_argument("--timeout", type=positive_timeout, default=120.0)
        else: child.add_argument("--job", required=True); child.add_argument("--timeout", type=positive_timeout, default=30.0)
    args = parser.parse_args(argv); arm_deadline(args.timeout)
    if args.command == "status" and not _opaque(args.job): parser.error("--job must be an opaque 24-character job ID")
    key = credential(args.api_key_file)
    if args.command == "status": result = status(args.server, key, args.job, args.timeout, False)
    else:
        if not LEGACY_NAME_RE.fullmatch(args.name): parser.error("invalid --name")
        source = source_bytes(args.zkir); selected = source_profile(source, args.profile); idem = args.idempotency_key or str(uuid.uuid4())
        if not IDEM_RE.fullmatch(idem): parser.error("invalid --idempotency-key")
        accepted = request(args.server, key, "/v1/publications?" + urllib.parse.urlencode({"name": args.name, "profile": selected}), "POST", source, {"Content-Type": "application/octet-stream", "Content-Length": str(len(source)), "Idempotency-Key": idem}, min(30, args.timeout))
        job = validate_job(accepted.get("job"), False); LAST_JOB = job; deadline = time.monotonic() + args.timeout
        while job["state"] not in ("published", "failed", "unknown") and time.monotonic() < deadline:
            time.sleep(min(.5, max(0, deadline - time.monotonic())))
            if time.monotonic() < deadline: job = status(args.server, key, job["id"], min(30, max(.1, deadline - time.monotonic())), False); LAST_JOB = job
        if job["state"] != "published":
            state = "pending" if time.monotonic() >= deadline and job["state"] not in ("failed", "unknown") else job["state"]
            emit({"schema": 1, "status": state, "job": job["id"], "stage": job["stage"]}); return 2
        result = job
    emit({"schema": 1, "status": result["state"], "job": result}); return 0


def run(entry, argv=None):
    try:
        return entry(argv)
    except ClientDeadline:
        emit({"schema": 1, "status": "pending" if LAST_JOB else "unknown", "job": LAST_JOB["id"] if LAST_JOB else None, "stage": LAST_JOB["stage"] if LAST_JOB else "request_outcome_unknown"}); return 2
    except (OSError, ValueError, RuntimeError) as error:
        emit({"schema": 1, "status": "error", "error": str(error)}, sys.stderr); return 1
    finally:
        if hasattr(signal, "SIGALRM"): signal.setitimer(signal.ITIMER_REAL, 0)
