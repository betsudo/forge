#!/usr/bin/env python3
"""Account-only customer publication Action. It never compiles, proves, or manages keys."""
from __future__ import annotations

import argparse
import hashlib
import json
import math
import os
import pathlib
import re
import signal
import stat
import sys

import forge_client as client
import forge_publications as publications
import forge_sources

SHA = re.compile(r"[0-9a-f]{64}")
CONTROL = re.compile(r"[\x00-\x1f\x7f]")
MAX_EVENT = 1024 * 1024


class SignedBundle:
    def __init__(self, root, metadata, raw, signature, manifest_raw, info_raw, source_raw):
        self.root, self.metadata, self.raw, self.signature = root, metadata, raw, signature
        self.manifest_raw, self.info_raw, self.source_raw = manifest_raw, info_raw, source_raw


def _exact(value, keys):
    return isinstance(value, dict) and set(value) == set(keys) and len(value) == len(keys)


def _json_array(raw, label):
    if raw in (None, ""):
        return None
    if not isinstance(raw, str) or len(raw) > 65536:
        raise RuntimeError(label + " exceeds input bound")
    try:
        value = json.loads(raw)
    except (ValueError, UnicodeDecodeError):
        raise RuntimeError(label + " must be a JSON array") from None
    if not isinstance(value, list) or len(value) > 128 or any(not isinstance(item, str) or not item or CONTROL.search(item) for item in value):
        raise RuntimeError(label + " must be a bounded JSON string array")
    return value


def _manifest_files(manifest):
    if not isinstance(manifest, dict) or manifest.get("manifest-version") != "1":
        raise RuntimeError("unsupported compiler manifest version")
    return publications.compiler_files(manifest)


def _validate_metadata(value, publisher):
    v2 = isinstance(value, dict) and value.get("schema") == "forge.publication/v2"
    keys = {"schema", "publisher", "contract", "zkir_version", "description", "source", "compiler", "integrity", "files", "signing_fingerprint"}
    if v2:
        keys |= {"source_package", "package_url"}
    if not _exact(value, keys) or value.get("schema") not in ("forge.publication/v1", "forge.publication/v2"):
        raise RuntimeError("unsupported closed publication schema")
    if value["publisher"] != publisher:
        raise RuntimeError("signed publisher identity differs from the authenticated account")
    contract = value.get("contract")
    if not _exact(contract, {"name", "version"}) or (not isinstance(contract.get("name"), str) or not publications.SLUG.fullmatch(contract["name"])) or not (isinstance(contract.get("version"), str) and (contract["version"] == "snapshot" or publications.SEMVER.fullmatch(contract["version"]))):
        raise RuntimeError("invalid signed contract identity")
    if value.get("zkir_version") not in ("3.0", "3.1") or not isinstance(value.get("description"), str) or not value["description"].strip() or len(value["description"]) > 2000:
        raise RuntimeError("invalid signed publication claims")
    source = value.get("source")
    if source is not None and (not _exact(source, {"repository", "revision"}) or not re.fullmatch(r"https://github\.com/[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+", str(source.get("repository", ""))) or source.get("revision") is not None and not publications.FP.fullmatch(str(source.get("revision", "")))):
        raise RuntimeError("invalid signed source claim")
    compiler = value.get("compiler")
    if not _exact(compiler, {"version", "runtime_version"}) or any(not isinstance(compiler[k], str) or len(compiler[k]) > 80 for k in compiler):
        raise RuntimeError("invalid signed compiler claim")
    integrity = value.get("integrity")
    if not _exact(integrity, {"manifest_path", "manifest_sha256"}) or integrity.get("manifest_path") != "compiler/contract-manifest.json" or not SHA.fullmatch(str(integrity.get("manifest_sha256", ""))) or not publications.FP.fullmatch(str(value.get("signing_fingerprint", ""))):
        raise RuntimeError("invalid signed publication integrity")
    if v2:
        package = value.get("package_url")
        if forge_sources.package_url(package) != package:
            raise RuntimeError("invalid signed package URL")
        source_package = value.get("source_package")
        if source_package is not None and (not _exact(source_package, {"manifest_path", "manifest_sha256"}) or source_package.get("manifest_path") != forge_sources.MANIFEST or not SHA.fullmatch(str(source_package.get("manifest_sha256", "")))):
            raise RuntimeError("invalid signed source package")
    files = value.get("files")
    if not isinstance(files, list) or not 1 <= len(files) <= 256:
        raise RuntimeError("invalid signed file inventory")
    mapped, previous, total = {}, "", 0
    roots = {"compiler", "contract", "keys", "zkir"} | ({"sources"} if v2 and value.get("source_package") else set())
    for item in files:
        path = item.get("path") if isinstance(item, dict) else None
        if not _exact(item, {"path", "sha256", "bytes"}) or not publications.safe_path(path) or path <= previous or path.split("/")[0] not in roots or not SHA.fullmatch(str(item.get("sha256", ""))) or type(item.get("bytes")) is not int or not 0 <= item["bytes"] <= publications.MAX_FILE:
            raise RuntimeError("invalid or duplicate signed file inventory")
        mapped[path] = item
        previous, total = path, total + item["bytes"]
    if total > publications.MAX_TOTAL or "compiler/contract-manifest.json" not in mapped or "compiler/contract-info.json" not in mapped or mapped["compiler/contract-manifest.json"]["sha256"] != integrity["manifest_sha256"]:
        raise RuntimeError("incomplete signed file inventory")
    if v2 and value.get("source_package") and mapped.get(forge_sources.MANIFEST, {}).get("sha256") != value["source_package"]["manifest_sha256"]:
        raise RuntimeError("signed source manifest is missing")
    return mapped


def _validate_compiler(metadata, files, manifest_raw, info_raw):
    manifest, info = publications.parse(manifest_raw), publications.parse(info_raw)
    if not isinstance(info, dict):
        raise RuntimeError("invalid compiler info object")
    declared = _manifest_files(manifest)
    for path, expected in declared.items():
        listed = files.get(path)
        if listed is None or listed["sha256"] != expected["sha256"] or listed["bytes"] != expected["bytes"]:
            raise RuntimeError("compiler inventory differs from signed publication")
    nonsources = [path for path in files if not path.startswith("sources/")]
    if "compiler/contract-manifest.json" in declared or len(nonsources) != len(declared) + 1:
        raise RuntimeError("signed compiler inventory is not closed")
    compiler = metadata["compiler"]
    if compiler["version"] != manifest.get("compiler-version") or compiler["runtime_version"] != manifest.get("runtime-version") or info.get("compiler-version") != compiler["version"] or info.get("runtime-version") != compiler["runtime_version"]:
        raise RuntimeError("signed compiler metadata versions disagree")
    circuits = [item.get("name") for item in info.get("circuits", []) if isinstance(item, dict) and item.get("proof") is True] if isinstance(info.get("circuits"), list) else []
    if not circuits or len(circuits) != len(set(circuits)) or any(not isinstance(name, str) or not client.NAME_RE.fullmatch(name) for name in circuits):
        raise RuntimeError("invalid compiler circuit roster")
    expected = {path for name in circuits for path in (f"keys/{name}.prover", f"keys/{name}.verifier", f"zkir/{name}.bzkir", f"zkir/{name}.zkir")}
    actual = {path for path in declared if path.startswith(("keys/", "zkir/"))}
    if actual != expected:
        raise RuntimeError("compiler circuit inventory is incomplete")


def _validate_sources(metadata, raw, files):
    package = metadata.get("source_package")
    if package is None:
        if raw is not None:
            raise RuntimeError("unexpected source manifest")
        return
    manifest = publications.parse(raw)
    keys = {"schema", "roots", "entrypoints", "files", "imports", "resolution", "compiler_version", "omitted"}
    if not _exact(manifest, keys) or manifest.get("schema") != "forge.sources/v1" or manifest.get("compiler_version") != metadata["compiler"]["version"]:
        raise RuntimeError("invalid closed source manifest")
    roots = manifest.get("roots")
    source_files = [item for item in metadata["files"] if item["path"].startswith("sources/") and item["path"] != forge_sources.MANIFEST]
    if not isinstance(roots, list) or not 1 <= len(roots) <= 9 or roots[0] != "sources/project" or any(root != f"sources/imports/{i-1}" for i, root in enumerate(roots) if i):
        raise RuntimeError("invalid source roots")
    if not isinstance(manifest.get("files"), list) or manifest["files"] != source_files or len(source_files) > 128 or sum(item["bytes"] for item in source_files) > forge_sources.MAX_TOTAL:
        raise RuntimeError("source inventory differs from signed publication")
    if any(item["bytes"] > forge_sources.MAX_FILE or not any(item["path"].startswith(root + "/") for root in roots) for item in source_files):
        raise RuntimeError("source inventory exceeds its signed roots or limits")
    names = {item["path"] for item in source_files}
    if any(item["bytes"] > forge_sources.MAX_FILE or not forge_sources.public_path(item["path"]) for item in source_files):
        raise RuntimeError("unsafe or oversized source file")
    entries = manifest.get("entrypoints")
    if not isinstance(entries, list) or not entries or any(not isinstance(item, str) for item in entries) or len(entries) != len(set(entries)) or any(path not in names or not path.endswith(".compact") for path in entries):
        raise RuntimeError("invalid source entrypoints")
    resolution, imports = manifest.get("resolution"), manifest.get("imports")
    if not _exact(resolution, {"algorithm", "complete"}) or resolution.get("algorithm") != "compact-lexical-scan/v1" or type(resolution.get("complete")) is not bool or not isinstance(imports, list) or len(imports) > 1024:
        raise RuntimeError("invalid source resolution")
    for edge in imports:
        if not _exact(edge, {"from", "kind", "specifier", "status", "target"}) or edge.get("from") not in names or edge.get("kind") not in ("import", "include") or not isinstance(edge.get("specifier"), str) or not 0 < len(edge["specifier"]) <= 512 or edge.get("status") not in ("resolved", "builtin", "unresolved") or edge["status"] == "resolved" and edge.get("target") not in names or edge["status"] != "resolved" and edge.get("target") is not None or edge["status"] == "builtin" and (edge["kind"] != "import" or edge["specifier"] != "CompactStandardLibrary"):
            raise RuntimeError("invalid source import inventory")
    omitted = manifest.get("omitted")
    if resolution["complete"] != (not any(edge["status"] == "unresolved" for edge in imports)) or not isinstance(omitted, list) or len(omitted) > 4096 or any(not isinstance(path, str) or len(path) > 512 for path in omitted):
        raise RuntimeError("inconsistent source resolution")


def load_signed(client_module, publications_module, root, metadata_path, signature_path, publisher):
    root = pathlib.Path(root).absolute()
    if root.is_symlink() or not root.is_dir():
        raise RuntimeError("compiler-dir must be a nonsymlink prepared publication tree")
    raw = client_module._read_file(metadata_path, publications_module.MAX_META, "signed publication metadata")
    if client_module.TOKEN_RE.search(raw.decode("utf-8", errors="ignore")):
        raise RuntimeError("signed publication metadata contains a Forge credential")
    if client_module.TOKEN_RE.search(raw.decode("utf-8")):
        raise RuntimeError("signed metadata contains a Forge credential")
    metadata = publications_module.parse(raw)
    files = _validate_metadata(metadata, publisher)
    signature_raw = client_module._read_file(signature_path, 16384, "detached publication signature")
    try:
        signature = signature_raw.decode("ascii")
    except UnicodeDecodeError:
        raise RuntimeError("detached publication signature must be ASCII armor") from None
    if not signature.startswith("-----BEGIN PGP SIGNATURE-----") or not signature.rstrip().endswith("-----END PGP SIGNATURE-----"):
        raise RuntimeError("detached publication signature must be ASCII armor")
    manifest_raw = publications_module.read_bundle_file(client_module, root, "compiler/contract-manifest.json")
    info_raw = publications_module.read_bundle_file(client_module, root, "compiler/contract-info.json")
    if len(manifest_raw) > publications_module.MAX_META or len(info_raw) > publications_module.MAX_META:
        raise RuntimeError("compiler metadata exceeds publication bound")
    _validate_compiler(metadata, files, manifest_raw, info_raw)
    source_raw = publications_module.read_bundle_file(client_module, root, forge_sources.MANIFEST) if metadata.get("source_package") else None
    if source_raw is not None and len(source_raw) > publications_module.MAX_META:
        raise RuntimeError("source manifest exceeds publication bound")
    _validate_sources(metadata, source_raw, files)
    for path, expected in files.items():
        data = publications_module.read_bundle_file(client_module, root, path)
        if len(data) != expected["bytes"] or hashlib.sha256(data).hexdigest() != expected["sha256"]:
            raise RuntimeError("prepared tree differs from signed inventory: " + path)
        if path.startswith("sources/") and client_module.TOKEN_RE.search(data.decode("utf-8", errors="ignore")):
            raise RuntimeError("signed source package contains a Forge credential")
        if path.endswith(".zkir"):
            client_module.source_profile(data, "zkir3" if metadata["zkir_version"] == "3.0" else "zkir31")
    return SignedBundle(root, metadata, raw, signature, manifest_raw, info_raw, source_raw)


def validate_context(env):
    event = env.get("GITHUB_EVENT_NAME")
    if event not in ("push", "workflow_dispatch"):
        raise RuntimeError("publishing is allowed only for push or workflow_dispatch events")
    repository = env.get("GITHUB_REPOSITORY", "")
    if not re.fullmatch(r"[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+", repository):
        raise RuntimeError("invalid GitHub repository context")
    event_path = env.get("GITHUB_EVENT_PATH")
    if not event_path:
        raise RuntimeError("GitHub event payload is required")
    payload = publications.parse(client._read_file(event_path, MAX_EVENT, "GitHub event payload"))
    if not isinstance(payload, dict):
        raise RuntimeError("invalid GitHub event object")
    observed = payload.get("repository")
    if not isinstance(observed, dict) or observed.get("full_name") != repository or observed.get("fork") is not False:
        raise RuntimeError("fork or mismatched repository context is not allowed")


def _one_line(value, label):
    if not isinstance(value, str) or not value or len(value) > 2048 or CONTROL.search(value) or "%0a" in value.lower() or "%0d" in value.lower() or value.startswith("::"):
        raise RuntimeError("unsafe " + label)
    return value


def write_outputs(path, receipt, manifest_sha, snapshot):
    publication_id = receipt.get("id")
    if not isinstance(publication_id, str) or not SHA.fullmatch(publication_id) or receipt.get("state") != "published" or receipt.get("expected_manifest_hash") != manifest_sha:
        raise RuntimeError("invalid final publication receipt")
    values = {
        "publication-id": publication_id,
        "compiler-manifest-sha256": manifest_sha,
        "provider-url": _one_line(receipt.get("pinned_base_url"), "provider URL"),
    }
    if snapshot:
        values["moving-base-url"] = _one_line(receipt.get("base_url"), "moving base URL")
    data = "".join(f"{name}={_one_line(value, name)}\n" for name, value in values.items()).encode("utf-8")
    target = pathlib.Path(path)
    flags = os.O_WRONLY | os.O_APPEND | os.O_NONBLOCK | os.O_NOFOLLOW
    fd = os.open(target, flags)
    try:
        info = os.fstat(fd)
        if not stat.S_ISREG(info.st_mode):
            raise RuntimeError("GITHUB_OUTPUT must be a regular nonsymlink file")
        # GITHUB_OUTPUT is a unique runner-created file for this step, with one writer.
        # Roll back caught write/deadline errors through this same descriptor; never truncate by path.
        try:
            client._write_all(fd, data)
        except BaseException:
            os.ftruncate(fd, info.st_size)
            raise
    finally:
        os.close(fd)


def _required(env, name):
    value = env.get("INPUT_" + name.replace("-", "_").upper(), "")
    if not value:
        raise RuntimeError("missing required input: " + name)
    if CONTROL.search(value):
        raise RuntimeError("invalid control character in input: " + name)
    return value


def action(env):
    validate_context(env)
    timeout = client.positive_timeout(env.get("INPUT_TIMEOUT", "600"))
    if not math.isfinite(timeout):
        raise RuntimeError("timeout must be finite")
    client.arm_deadline(timeout)
    server = client.server_url(env.get("INPUT_SERVER", "https://zkir.download"))
    output_path = env.get("GITHUB_OUTPUT", "")
    if not output_path or not stat.S_ISREG(os.lstat(output_path).st_mode):
        raise RuntimeError("GITHUB_OUTPUT must be an existing regular nonsymlink file")
    key = client.credential(pathlib.Path(_required(env, "api-key-file")))
    root = pathlib.Path(_required(env, "compiler-dir"))
    signed_meta, signed_sig = env.get("INPUT_SIGNED_METADATA_FILE", ""), env.get("INPUT_SIGNED_SIGNATURE_FILE", "")
    signing_key = env.get("INPUT_SIGNING_FINGERPRINT", "")
    signed_mode = bool(signed_meta or signed_sig)
    if signed_mode != bool(signed_meta and signed_sig) or signed_mode == bool(signing_key):
        raise RuntimeError("choose exactly one mode: signing-fingerprint or signed metadata and signature files")
    identity = publications.validate_publisher(client.request(server, key, "/v1/account", timeout=timeout).get("publisher"))
    claim_names = ("contract-name", "contract-version", "zkir-version", "description", "repository", "revision", "source-dir", "source-files", "source-root", "import-dirs", "package-url")
    if signed_mode:
        if any(env.get("INPUT_" + name.replace("-", "_").upper(), "") for name in claim_names):
            raise RuntimeError("signed mode rejects source and metadata claim inputs")
        bundle = load_signed(client, publications, root, pathlib.Path(signed_meta), pathlib.Path(signed_sig), identity)
    else:
        repository = env.get("INPUT_REPOSITORY") or None
        revision = env.get("INPUT_REVISION") or None
        args = argparse.Namespace(
            from_compiler=root, contract_name=_required(env, "contract-name"), contract_version=_required(env, "contract-version"),
            zkir_version=_required(env, "zkir-version"), description=_required(env, "description"), repository=repository,
            revision=revision, signing_key=signing_key, source_dir=pathlib.Path(env["INPUT_SOURCE_DIR"]) if env.get("INPUT_SOURCE_DIR") else None,
            source_file=[pathlib.Path(item) for item in (_json_array(env.get("INPUT_SOURCE_FILES"), "source-files") or [])] or None,
            source_root=pathlib.Path(env["INPUT_SOURCE_ROOT"]) if env.get("INPUT_SOURCE_ROOT") else None,
            import_dir=[pathlib.Path(item) for item in (_json_array(env.get("INPUT_IMPORT_DIRS"), "import-dirs") or [])] or None,
            package_url=env.get("INPUT_PACKAGE_URL") or None,
        )
        root_value, metadata, raw, manifest, info = publications.prepare(client, args, identity)
        signature = publications.sign_metadata(client, raw, signing_key, timeout)
        source_raw = root_value.sources.raw if metadata.get("source_package") else None
        bundle = SignedBundle(root_value, metadata, raw, signature, manifest, info, source_raw)
    receipt = publications.submit(client, server, key, bundle.root, bundle.metadata, bundle.raw, bundle.signature, bundle.manifest_raw, bundle.info_raw, bundle.source_raw, timeout, identity, require_signature_match=signed_mode)
    output = env.get("GITHUB_OUTPUT", "")
    if not output or CONTROL.search(output):
        raise RuntimeError("GITHUB_OUTPUT is required")
    write_outputs(output, receipt, bundle.metadata["integrity"]["manifest_sha256"], bundle.metadata["contract"]["version"] == "snapshot")


def main():
    try:
        action(os.environ)
        return 0
    except Exception as error:
        message = client.TOKEN_RE.sub("[REDACTED]", str(error))
        message = CONTROL.sub(" ", message)[:1000]
        print(json.dumps({"status": "error", "error": message}, ensure_ascii=True), file=sys.stderr)
        return 1
    except Exception:
        print(json.dumps({"status": "error", "error": "invalid publication input or publishing operation failed; inspect account before retry"}), file=sys.stderr)
        return 1
    finally:
        if hasattr(signal, "SIGALRM"):
            signal.setitimer(signal.ITIMER_REAL, 0)


if __name__ == "__main__":
    raise SystemExit(main())
