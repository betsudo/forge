# Fully local Docker/DID artifact lane

> **Source availability (2026-12-11):** this guide describes the locally accepted
> implementation `8216e32dae1447da22b0189ebe359fe5fb39f1ff` and separate signed
> docs delivery `35e4ef33c47cd5937e2a40f3316c85783ccd4065`. The documentation PR
> does not publish that implementation. A fresh clone of the audited remote
> `main` at `1c11aa0` does not contain `integration/local-mvp/run.py`.
> Run the commands below from the qualified local delivery with its explicit
> inputs/images, or wait for separately reviewed implementation publication.
> [Acceptance](https://github.com/betsudo/forge/issues/66#issuecomment-7609915538) ·
> [measured effort](https://github.com/betsudo/forge/issues/66#issuecomment-7609666125).

## Reviewed local qualification (2026-12-11)

Accepted integration source is `8216e32dae1447da22b0189ebe359fe5fb39f1ff`;
the immutable native image input remains `8ac53e2`. The current campaign passed
all 12 artifact circuits and cold/warm/recovered downloaded deactivate lanes:
15 assertions, three fresh proofs, three verifications and six negative controls.
Independent Pi and Cloudflare reviews passed after the separately admitted
owned-resource cleanup correction. The [delivery index](https://github.com/betsudo/forge/issues/66#issuecomment-7609915538)
binds exact receipts, current versus rejected history and component reuse.
The coordinator published the [canonical report](https://github.com/betsudo/forge/issues/66#issuecomment-7609666125)
and [scoped source reviews](https://github.com/betsudo/forge/issues/66#issuecomment-7609684574).
The later documentation commit is separate from the tested source.

The additional live-timeout check used a controlled detached owned fixture and
an actual `docker wait` client timeout, observing it running immediately before
the unchanged production cleanup stopped and removed it. It does not show that
an attached `docker run` naturally leaves a surviving process. Original timeout
receipts and the initial evidence-gap review remain retained history.

This qualification is local only. It establishes no PR/hosted CI, cloud deployment,
production capacity, full compiler-view/large streaming (#58), or complete DID
transaction suite acceptance. Pi broad-task completion friction is deferred (#70);
no persistent supervisor runs. The following commands are explicit rerun
instructions, not evidence that another campaign has executed.

## Automated acceptance

Run the all-12 artifact lifecycle and three genuine downloaded deactivate proof
lanes with one command. Supply the trusted SHA-256 from the exact locked host
helper build receipt; an old historical helper binary is not accepted implicitly.
The native CLI/API run in Linux ARM64 Docker; the supplied proof helper runs on
the Nix host. This is not a Linux proof-helper or whole DID transaction CI claim.

```sh
./bootstrap.sh -- python3 -B integration/local-mvp/run.py verify \
  --source /explicit/midnight-did-v0.7.0 \
  --compiler-dir /explicit/compact-0.31.1/aarch64-darwin \
  --params-dir /explicit/verified-zk-params \
  --prover /explicit/prove-did-fixture \
  --prover-sha256 TRUSTED_64_HEX_BINARY_SHA256 \
  --forge-image sha256:LOADED_NATIVE_IMAGE_ID \
  --work "$PWD/.local/local-mvp-UNIQUE" \
  --output "$PWD/.local/local-mvp-UNIQUE.json"
```

Work/output must be absent and outside the consumer source; output is outside
work. Register the exact work path in the iteration resource ledger. Verification
checks the source/compiler/lock/parameters, freshly emits the 12 expected circuits,
and uses a separate Docker image with the unchanged DID fixture dependency lock.
It exercises native CLI/API import, cold materialization, verified warm
ensure/prepare/API hits, inspect, resolve, export, stats and actual publication.
Each cold/warm/recovered proof lane freshly downloads and hashes the descriptor
and all four members through the Docker Worker, executes five DID assertions
inside Docker, and proves using the downloaded source/prover/verifier on the host.
Binary IR is downloaded, hash checked and compared with native exports. Eviction
must preserve actual identities and persistent exports. The required totals are
15 assertions, three proofs, three verifications and six negative controls.

The one-hour campaign has bounded command/HTTP timeouts, records failure as well
as success, and stops its owned project in cleanup. It retains bind data, images,
manifests and receipts for review and audited cleanup. A failed campaign is not
silently resumed or accepted. No successful execution is implied by this runbook.
The manual commands below also require `--prover-sha256` with the trusted pin.

Miniflare 5 receives an explicit module manifest and typed bindings. Development
registry, telemetry, local Explorer and inspection front doors are disabled.
The launcher selects a project-local `/28` from `10.253.0.0/16` after comparing
all current Docker IPv4 allocations and nondefault host routes, including broad
VPN supernets. It validates the created network's labels, ID and subnet and fails
on ambiguous/unavailable inventory, exhaustion or a creation race;
it never prunes other networks or changes the daemon's automatic pools. Operators
must ensure this local range is suitable for their host/VPN routing.
The workerd trust store comes from the digest-pinned Node built-in roots, without
an unpinned OS package install. Reader stream chunks and their final contiguous
buffer can coexist; publisher JSON/base64 buffers are separate. Already handed-off
workerd/kernel/network buffers and GC are outside observable stream drain. Memory
samples on a shared Docker host do not establish production capacity. The private
adapter admits one bounded body/publication and retains ownership for unresolved
storage work. Docker Desktop may retain bind-directory descriptors after container
removal; defer those exact paths until the inactive-use audit passes.

This experimental lane runs the existing native Forge image beside a programmatic
Miniflare/workerd process with persistent local R2. It is local packaging, not an
S3, Cloudflare Access, TLS, registry, SDK-manifest, or production-capacity claim.
The Worker is read-only and GET never generates artifacts.

## Fixed boundaries

- Native image input remains the separately recorded `8ac53e2` source. The code
  under `integration/local-mvp` does not replace Forge validation or keygen.
- Miniflare `5.20261208.1`, workerd `1.20261208.1`, compatibility date
  `2026-12-08`, and the digest-pinned Node 24 arm64-capable image are selected in
  `integration/local-mvp/package.json` and `container/local-mvp/Dockerfile`.
- Members are at most 2 MiB and descriptors at most 16 KiB. One request is
  admitted per isolate for at most 30 seconds. Bytes are fully fetched, bounded,
  and hashed before GET, HEAD, conditional, or range success.
- The descriptor is the native `ArtifactDescriptor`; it is the last R2 write and
  the only commit marker. The receipt pins its SHA-256 and the full bundle,
  derivation, and artifact-set tuple.
- Reader and publisher tokens are distinct. The publisher adapter is available
  only on the Compose network and rejects overlap, so one publication mutates R2
  at a time. There is no mutation, explorer, R2, or debug HTTP route on the host.

## Inputs and lifecycle

Use an absent run-owned work directory, an output path outside it, the exact DID
v0.7.0 checkout at commit `4e7f6b0f69bf4e2c8506a9693f8d0c3dfe68e550`,
Compact 0.31.1 compiler directory, verified k11/k12 parameters, the built
`prove-did-fixture`, and the already loaded native Forge image. No private path is
a default.

Run every command through the Nix bootstrap. The launcher checks the tracked DID
source and lock bytes, compiler versions, parameter digests, non-symlink inputs,
and at least 50 GiB free before starting. It creates unique loopback ports,
project/network labels, three local token files, and bind-backed Forge/R2 data.
Every native image invocation binds `/data`, so its declared volume cannot create
an anonymous volume.

```sh
./bootstrap.sh -- python3 integration/local-mvp/run.py up \
  --source /explicit/midnight-did \
  --compiler-dir /explicit/compact-0.31.1 \
  --params-dir /explicit/zk-params \
  --prover /explicit/prove-did-fixture \
  --prover-sha256 TRUSTED_64_HEX_BINARY_SHA256 \
  --forge-image midnight-zkir-forge:immutable-8ac53e2 \
  --work "$PWD/.local/local-mvp-RUN" \
  --output "$PWD/.local/local-mvp-up.json"
```

Import and materialize each of the 12 hashes listed in
`benchmarks/did/expected-zkir.json` through the native API/CLI, retaining the
returned known IDs in the run receipt. Only one materialization may run at a
time. Publish each ready set with:

```sh
./bootstrap.sh -- python3 integration/local-mvp/run.py publish \
  --source /explicit/midnight-did --compiler-dir /explicit/compact-0.31.1 \
  --params-dir /explicit/zk-params --prover /explicit/prove-did-fixture \
  --prover-sha256 TRUSTED_64_HEX_BINARY_SHA256 \
  --forge-image midnight-zkir-forge:immutable-8ac53e2 \
  --work "$PWD/.local/local-mvp-RUN" \
  --output "$PWD/.local/deactivate-publication.json" \
  --bundle-id FULL_64_HEX_BUNDLE_ID
```

The publisher refetches the authenticated inventory and all four objects, checks
the ready/materialized tuple and every actual byte, conditionally creates R2
objects, reads them back, then commits and reads back the descriptor. Matching
partial staging is recoverable; conflicting existing bytes are not overwritten.

Use the reader URL from the up receipt and the receipt tuple/pin to download
`descriptor`, `source`, `binary_ir`, `prover`, and `verifier`. Supply the reader
bearer value from the run-owned token file without printing it. Hash every
response against the publication receipt. Feed the **downloaded** source, prover,
and verifier to `prove-did-fixture`, and compare downloaded binary IR with native
output. Cold, warm, and post-eviction/regeneration lanes must each rerun the five
DID deactivate assertions, fresh proof, positive verification, changed-binding
rejection, and corrupt-proof rejection. A prior proof result is never acceptance.

Stop only the owned project (no `--volumes` and no prune):

```sh
./bootstrap.sh -- python3 integration/local-mvp/run.py down \
  --source /explicit/midnight-did --compiler-dir /explicit/compact-0.31.1 \
  --params-dir /explicit/zk-params --prover /explicit/prove-did-fixture \
  --prover-sha256 TRUSTED_64_HEX_BINARY_SHA256 \
  --forge-image midnight-zkir-forge:immutable-8ac53e2 \
  --work "$PWD/.local/local-mvp-RUN" \
  --output "$PWD/.local/local-mvp-down.json"
```

The stop path uses `owned-resources.json`, written durably before launch, with
unique names/nonces, role/owner/project labels and actual IDs/cidfiles. It
revalidates each exact ID before stop/removal; it never runs project-wide down or
remove-orphans. Timed-out fixtures are recovered separately, without blocking
safe service cleanup. Foreign/missing-owner/raced records are preserved; foreign
network endpoints are never disconnected. A held or unresolved resource produces
a truthful partial receipt and failure status, with the manifest retained for a
later explicit recovery attempt. No age-based takeover or name-only deletion is
used. This cooperative control does not promise cleanup after SIGKILL or arbitrary
same-user/daemon tampering. Bind data, receipts and needed images remain for review.

`check_cleanup.py --work ABSENT --output OUTSIDE --image PINNED_NODE_IMAGE`
exercises actual Docker timeout, failure and a deliberately foreign test endpoint
using synthetic Node processes, without key generation. Its foreign control is
created and finally removed only by that test actor. Run it through `bootstrap.sh`.

## Source and runtime checks

The first suite is a protocol fixture and does not qualify DID artifacts. The
second executes the same Worker against actual Miniflare/workerd and local R2.
Dependencies are installed only inside Docker.

```sh
./bootstrap.sh -- python3 integration/local-mvp/run.py test \
  --source /explicit/midnight-did --compiler-dir /explicit/compact-0.31.1 \
  --params-dir /explicit/zk-params --prover /explicit/prove-did-fixture \
  --prover-sha256 TRUSTED_64_HEX_BINARY_SHA256 \
  --forge-image midnight-zkir-forge:immutable-8ac53e2 \
  --work "$PWD/.local/local-mvp-test-UNIQUE" \
  --output "$PWD/.local/local-mvp-protocol-test.json"
```

These checks must be followed by the real 12-circuit Docker lifecycle and three
downloaded deactivate proof lanes above. Record exact source/image/lock/runtime
hashes and observed container resource/RSS peaks; do not infer deployed capacity.
