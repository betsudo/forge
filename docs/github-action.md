# Customer publishing Action

The root composite `action.yml` publishes **existing** complete Compact compiler
output to an existing Forge account. It does not compile, generate keys, import
keys, execute proofs, grant organization roles, or attest a build. Repository,
revision, description, and provenance fields are signed publisher claims—not
verified-workflow or reproducible-build claims.

Pin the Action by a reviewed full commit SHA. The inert example at
[`examples/publish-contract.yml`](examples/publish-contract.yml) intentionally
pins the public runtime revision `6d4043223139642e586f948c483b6043e0e2dbf7`.

## Admission and credentials

Only `push` and `workflow_dispatch` events from the event payload's non-fork
`github.repository` are accepted. Pull request, pull-request-target, fork, and
other contexts fail closed. Windows is not claimed; current support is POSIX
GitHub Linux/macOS runners with Python 3.11 or newer, plus GPG only in signing mode.

Create the API key as an existing current-owner, regular, nonsymlink file with
mode `0600` (recommended); pass its path through `api-key-file`. The existing
predicate also accepts owner-only `0400` and `0700`; group/other access and
symlinks are rejected. Never pass the key value as an
input. The Action performs no default Forge config lookup and does not place the
credential in argv, outputs, logs, archives, or caches. An existing signer must
already be available to GPG and registered for the authenticated account. There
is no secret-key import, key generation, signer provisioning, or caller Git
configuration fallback.

## Exclusive modes

### Sign existing compiler output

Set `compiler-dir`, `signing-fingerprint`, `contract-name`, `contract-version`,
`zkir-version`, and `description`. `repository` and `revision` are optional,
explicit **public** claims; neither defaults from workflow context. Omit both
to publish no repository/ref claim. A revision requires a repository; repository
alone may leave revision unset. This helps avoid disclosing a private project
name, but does not make the published compiler bytes or metadata private.
These remain publisher claims. JSON 3.0 and 3.1 are the only supported source versions, retaining their
server-side pinned backend and serialization profiles.

Optional source inputs match the existing publisher behavior without repository
or directory discovery: one `source-dir`, or `source-files` as a JSON string
array; optional `source-root`, `import-dirs` JSON array, and `package-url`. Only
explicit approved roots are read. Review source contents before publishing.

### Forward an existing signed publication

Set both `signed-metadata-file` and `signed-signature-file`, omit
`signing-fingerprint` and all metadata/source options, and make `compiler-dir` a
fully prepared tree containing every path in the signed inventory. This supports
closed `forge.publication/v1` and `/v2` trees, including prepared `sources/`
paths. The Action preserves raw metadata and detached signature bytes, validates
the complete compiler/source inventories and hashes, and neither normalizes,
re-signs, nor resolves sources. The authenticated server account and its current
registered GPG key remain authoritative.

## Outputs and failure boundary

Outputs are written only after final commit and anonymous, no-redirect readback
of the exact publication and compiler manifest (and exact detached signature in pre-signed mode):

- `publication-id`: SHA-256 of raw `publication.json`;
- `compiler-manifest-sha256`: SHA-256 of the original raw compiler manifest;
- `provider-url`: immutable `pinned_base_url`;
- `moving-base-url`: separately labeled mutable URL, only for `snapshot`.

Pre-signed replay also compares the anonymous public signature bytes with the supplied packet, including an already published release. A mismatch fails; the immutable stored signature is never replaced. Ordinary signing-mode/CLI replay may create a different valid signature over identical metadata; it retains the earlier immutable signature and checks raw publication/manifest bytes. This is a byte-preservation policy, not an additional authentication method.

The finite `timeout` defaults to 600 seconds. A mutation that loses its response
is not replayed automatically; inspect the account before an explicit retry. No success outputs are written before these checks. Caught write or deadline errors restore the original size of the unique, single-writer per-step `GITHUB_OUTPUT` file through its original descriptor. This is not transactional output under arbitrary SIGKILL, power loss, filesystem rollback failure or an uncooperative concurrent writer; never trust output fields from a failed step. Public SDK GETs carry no authorization and
reject redirects.

## Reproducible source package

The operator-only generator builds an archive from exactly five runtime files plus the unchanged non-runtime `LICENSE` notice:

```sh
python3 scripts/package-forge-action.py /tmp/forge-action.tar.gz
```

Paths, modes, mtime, ownership, tar order, and gzip header are fixed. The
archive includes no credential, Git metadata, environment data, test, example,
or generator. The extracted entrypoint resolves imports from its immutable
Action checkout and runs independently of caller CWD, Nix, Node, or the rest of
this repository.

Local tests and package checks do not qualify GitHub-hosted execution, production
publication, Marketplace distribution, proofs, compilation, or provider SDK
compatibility. Those remain separate operator acceptance gates.

## First-run checklist

1. Build with your existing pinned compiler, retain its complete output, and choose a contract name/version. Forge does not run that build for you.
2. For a hosted runner, prepare and sign publication metadata beforehand using the account's existing registered key, then make the complete signed tree and both raw signed files available to the job. The example uses this mode and needs no GPG private key on the runner. A dedicated runner with an already available signer can instead use signing mode.
3. Create a Forge publishing API key in the account UI and place it in your repository/environment secret `FORGE_API_KEY`. The example writes it into a fresh mode-0700 directory/mode-0600 file and removes that exact directory afterward. The Action itself neither provisions nor imports credentials. Restrict jobs with publishing secrets to trusted build code and protected refs/environments.
4. Review the full Action commit pinned in the example, then insert your build/download stage and actual paths. The documentation example is inert until copied and configured in your repository.
5. Keep `provider-url` and `compiler-manifest-sha256` in trusted application configuration. A snapshot's `moving-base-url` is separate and mutable.

The service currently accepts account owners only. An organization-looking repository name cannot authorize an organization publication. No `id-token: write` permission is needed by this initial Action; GitHub App grants/OIDC are not available. Hosted-runners, automatic secret import, enterprise policies and Marketplace distribution are not qualified by local packaging tests.

### New publications with an existing signer

The compiler's `compiler/contract-manifest.json` is not Forge's signed
`publication.json`. This slice does not add a prepare-only CLI to create an
offline Forge metadata packet. Use pre-signed mode when your pipeline already
has that packet. To publish a new compiler build directly, use signing mode on
a trusted runner where the account's registered signing key is already available:

```yaml
# Example step for an already provisioned runner; replace all paths/values.
- uses: betsudo/forge@6d4043223139642e586f948c483b6043e0e2dbf7
  with:
    api-key-file: /absolute/protected/forge-api-key
    compiler-dir: managed/example
    signing-fingerprint: REPLACE_WITH_FULL_REGISTERED_PRIMARY_FINGERPRINT
    contract-name: example
    contract-version: 1.0.0
    zkir-version: '3.1'
    description: My contract
```

A fresh `ubuntu-latest` runner has no personal GPG signer. Signing mode will fail
until the caller supplies one through its own reviewed runner setup. No GPG
private key or passphrase input is accepted by the Action; unattended unlocking
and secret provisioning remain caller responsibilities. A successful signed
packet test does not qualify those caller-specific steps.

The example records its nonsecret temporary-directory/file handles before writing the credential. Handled setup failure cleans that exact directory; successful setup leaves the file for the explicit always-cleanup step. SIGKILL, machine loss and a runner that never executes cleanup remain caller operational limits.

## Local qualification and current source

The account/GPG component was accepted at9be2a294; effective source5231aee14
adds explicit provenance opt-in with24Action/80total focused Python checks.
Actual local integration forwarded the unchanged signed53-file DID bundle
through the qualified Worker authority; SDK5.0.3/6.0.0 each checked prover, verifier
and binary IR for all12circuits, plus wrong-pin, missing, replay and revocation
controls. This is ZKIR3.1/runtime0.21.0 retrieval evidence, not a fresh3.0 proof
or a hosted customer workflow. The initial origin-fixture failure and its
same-window continuation remain recorded. Metadata schema v2 is a service
metadata format, not ZKIR v2 support.

The actual final Pi verdict remains BLOCKED in the checked metrics; root and
the independent reviewer disposed the literal0600 wording as a nonblocking
owner-only-mode limit. No verdict or missing first developer usage was invented.
The public runtime revision is `6d4043223139642e586f948c483b6043e0e2dbf7`, independently reviewed and GitHub-signature verified. Required exact-head repository CI is pending for this documentation checkpoint; a public revision is not a hosted customer publication. Organization authority stays deferred. See the [safe evidence index](evidence/customer-publishing-action-index.json).
