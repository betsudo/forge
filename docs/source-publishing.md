# Optional source publishing

Publish sources only when you intend them to be public. Artifact-only publishing
remains supported; private repositories do not have to disclose contract source.

Add either a prepared public source directory or one or more Compact entrypoints
to the existing complete compiler publication command:

```sh
python3 zkforge.py --timeout 600 publish \
  --from-compiler /absolute/managed/my-contract \
  --contract-name my-contract --contract-version 1.0.0 \
  --zkir-version 3.1 --description "My contract" \
  --signing-key FULL_GPG_PRIMARY_FINGERPRINT \
  --source-dir /absolute/public-source \
  --package-url https://www.npmjs.com/package/@my-org/my-contract/v/1.0.0
```

Or select entrypoints explicitly:

```sh
python3 zkforge.py --timeout 600 publish \
  --from-compiler /absolute/managed/my-contract \
  --contract-name my-contract --contract-version snapshot \
  --zkir-version 3.1 --description "Development contract" \
  --signing-key FULL_GPG_PRIMARY_FINGERPRINT \
  --source-root /absolute/repository/packages \
  --source-file /absolute/repository/packages/contract/src/did.compact \
  --source-file /absolute/repository/packages/contract/src/other.compact \
  --import-dir /absolute/public-compact-library
```

`--source-dir` and `--source-file` are mutually exclusive. Directory selection
includes its ordinary files, allowing README/build instructions and lockfiles.
It skips hidden entries, common credential names and cache/generated directories
(`node_modules`, `target`, `dist`, `build`, `managed`, `coverage`, `__pycache__`).
The source manifest records those omissions. This is not a comprehensive secret
scanner: review the prepared directory before publishing. Explicit entrypoints
must be `.compact` files; hidden/credential paths and all symlinks are refused.

Without `--source-root`, a directory is its own approved root; explicit files
must share one parent. Use an explicit root to approve a larger tree. For example,
DID's `../../jubjub-schnorr/src/schnorr` import is included when that sibling
package lies inside the approved root. An import escaping every approved root is
reported unresolved; its bytes are not read. Absolute POSIX/Windows imports are
also unresolved, never reinterpreted as relative paths. No environment `COMPACT_PATH`,
network download, repository clone, compiler or build script is executed.

The lexical scan recognizes comments, quoted/bare imports, selective imports,
generics, prefixes and includes. It searches relative to the importing file,
then the declared root and ordered `--import-dir` roots. Cycles are deduplicated.
Bare `CompactStandardLibrary` is recorded as a compiler-provided dependency.
Visible local-module ambiguity is reported unresolved. Include-spliced scope and
other compiler semantics are not certified. `resolution.complete` means only
that this best-effort lexical scan found no unresolved edge; it is not a compiler
or reproducibility attestation. Inspect `sources/source-manifest.json` before
claiming a complete rebuild recipe. Include appropriate dependency locks,
compiler/toolchain pins and build instructions yourself.

Each source file is limited to2MiB, with at most128 payload files and16MiB total.
All compiler and source files together, including the source manifest, must stay
within1,024 files/32GiB and the account’s remaining50GB allowance. Canonical package paths use safe ASCII names, at most six
segments and180 characters. The directory scan is limited to4096 entries.
File identity, size and timestamps are checked using nonsymlink directory/file
descriptors; each source is reread and compared before upload.

## Signed metadata and references

New source/package options use `forge.publication/v2`. Existing artifact-only
commands still produce `forge.publication/v1`, preserving existing IDs. V2 adds:

- `source_package`: nullable path and SHA-256 of `sources/source-manifest.json`.
- `package_url`: nullable publisher-supplied npmjs or GitHub Packages link.

The source manifest inventories payload files only. The publication inventory
includes both that manifest and all source payloads, avoiding a self-hash cycle.
The existing detached GPG signature binds the exact publication JSON and thereby
the source-manifest and payload hashes. The service validates these references
and verifies uploaded bytes before public commit. Original compiler metadata and
`compiler/contract-manifest.json` remain byte-for-byte unchanged; SDK integrity
checks continue to cover the original compiler files.

Package references are optional public HTTPS URLs, for example:

```text
https://www.npmjs.com/package/@my-org/my-contract/v/1.0.0
https://github.com/OWNER/REPOSITORY/pkgs/npm/PACKAGE
```

No credentials, custom ports, query strings or fragments are accepted. Forge
never fetches or executes the referenced package. Its version is independent of
the contract release version. A link does not prove registry ownership, artifact
byte equivalence or reproducible compilation.

Existing immutable releases are not rewritten to add sources. Publish a new
SemVer version or explicitly update your mutable `snapshot` instead.
