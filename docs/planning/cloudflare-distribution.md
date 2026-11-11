# Forge hosted architecture: publish, build, serve

Status: proposed, 2026-11-12. Related: [Forge roadmap](roadmap.md),
[#8](https://github.com/betsudo/forge/issues/8), [hosted OpenSpec](../../openspec/changes/hosted-artifact-delivery/proposal.md).
Paths and names below are proposals. No cloud infrastructure is provisioned.

## Product boundary

Forge publishes the exact prover and verifier keys and compiler files that a
Midnight contract consumer needs. It accepts an already built compiler release
first. Later, authorized clients can ask Forge to generate keys from exact ZKIR
under a pinned recipe. Consumers fetch by immutable manifest digest through
standard Midnight SDK providers. Proofs and their verification stay with the
consumer. This is not a CI speedup project.

**A build result is not automatically a compiler release.** A ZKIR-only build
can produce binary IR and keys. It cannot reconstruct trusted compiler metadata
or prove those keys belong to an existing contract release. A release must
include the complete original compiler output, or pass a separately qualified
compiler/package path which owns generation of that metadata. Never rewrite a
compiler manifest to bless arbitrary generated keys.

## Components

```mermaid
flowchart LR
    P[Publisher CLI / qualified compiler] -->|authenticate and commit| W[Cloudflare Worker API]
    P -->|conditional S3 uploads| R[(Private R2 objects)]
    W -->|create immutable release descriptor| M[(Private R2 release records)]
    C[Midnight FetchZkConfigProvider] -->|HTTPS + pinned manifest digest| W
    W -->|resolve committed path| M
    R -->|stream exact bytes or range| W
    W -. phase 2: admit and track builds .-> D[(D1 job ledger)]
    B[Native Linux Forge builder] -. claim and finish via API .-> W
    B -. inputs and verified outputs .-> R
```

| Component | First choice and responsibilities |
| --- | --- |
| Edge API and serving | A thin Rust/Wasm Worker using Cloudflare's [workers-rs](https://developers.cloudflare.com/workers/languages/rust/) SDK and serde. Separate Cargo workspace/lock from native Forge. Authenticate, validate small request bodies, resolve committed views and stream R2 responses. Prove bindings and streaming in a narrow spike before settling the runtime; TypeScript is a fallback if it materially simplifies this boundary. |
| Object storage | Cloudflare R2 Standard with private bindings and separate staging/committed trust boundaries. Direct S3-compatible uploads from a trusted operator tool, using conditional creates. Keep control records writable only through the Worker. R2 is strongly consistent through bindings and S3; a CDN can change what clients observe. [R2 consistency](https://developers.cloudflare.com/r2/reference/consistency/) · [conditional writes](https://developers.cloudflare.com/r2/api/s3/conditional-operations/) |
| Publisher and verifier | Reuse native Rust Forge CLI and `publish-view` / `verify-view` logic, SHA-256, existing manifest/path validation and exact profile descriptors. Add a small transport adapter; candidate `aws-sdk-s3` for R2 streaming/multipart, qualified against R2 rather than assumed compatible. No new crypto implementation. |
| Key builder | Phase 2: one isolated Linux x86_64 process/container running pinned Nix Forge and its existing official Midnight workers, with verified SRS parameters. Start with `zkir31` candidate: JSON 3.1, pinned ZKIR `e82d81d2…` / Ledger `9a8777c4…`, separately qualify exact compiler and SDK versions. Do not change existing v2 or JSON 3.0 pins. |
| Build state | Phase 2: Cloudflare D1, one row per job and conditional claim/finalize transitions via the Worker. The native worker polls for jobs with bounded backoff. No D1 on the initial publish/read path, no queue or Durable Object until the workload justifies it. [D1 Worker API](https://developers.cloudflare.com/d1/worker-api/d1-database/) |
| Consumers and operations | Use the actual pinned `@midnight-ntwrk/midnight-js-fetch-zk-config-provider` in HTTPS tests and Node provider for a local baseline. Use Workers logs and R2 metrics plus native Rust structured logs. Keep local Axum API and SQLite store for local use, not as edge runtime dependencies. |

Workers' isolate memory and request limits make it inappropriate to buffer
large uploads or run native proving libraries there. Large responses must
stream. Start generation on one measured Linux runner. Cloudflare Containers
are a possible native host only after image startup, memory, scratch/SRS disk,
job duration and cost fit the measured envelope. It need not be Cloudflare on
day one. [Workers limits](https://developers.cloudflare.com/workers/platform/limits/) ·
[Container limits](https://developers.cloudflare.com/containers/platform/limits/)

## Proposed API

| Operation | Contract |
| --- | --- |
| `GET /v1/profiles` | Exact supported recipes and limits for this deployment. A selector is a label, never a substitute for full recipe identity. |
| `POST /v1/publications` | Trusted publisher commits a verified complete view descriptor after uploading objects. Return `201` on commit, `200` for the same verified release and `409` for a conflicting descriptor at the same identity. Response includes `manifest_sha256` and SDK `view_url`. |
| `GET /v1/publications/{manifest_sha256}` | Release status and safe provenance for authorized callers. No listing required for first use. |
| `GET/HEAD /views/{manifest_sha256}/{path}` | Read only files in a committed view. Keep the compiler path layout, including `compiler/contract-manifest.json`, `compiler/contract-info.json`, `keys/<circuit>.prover`, `keys/<circuit>.verifier` and required ZKIR/runtime files. Never generate keys. |
| `POST /v1/builds` | Phase 2: accept an immutable source reference/hash, profile, and bounded build options. Authenticate, enforce admission limits and return `202` and a status URL. Reuse an idempotency key only for the same canonical request. |
| `GET /v1/builds/{id}` | Phase 2: return queued/running/succeeded/failed/canceled, safe reason, exact recipe and completed artifact-set reference. Succeeded does not mean published. Native claim/renew/finish endpoints are internal and role-restricted. |

Existing local `/v1/bundles` and synchronous materialization are separate; do
not silently change their contract. Make hosted API OpenAPI and provider fetch
examples part of the implementation. Initial deployment: one publisher group
and one reader group; no cross-tenant catalog or public anonymous upload.

## Access and operational boundaries

Use separate operator/API and consumer HTTPS hostnames or Access applications
with explicit publisher and reader policies. A first machine-to-machine
candidate is [Cloudflare Access service tokens](https://developers.cloudflare.com/cloudflare-one/access-controls/service-credentials/service-tokens/)
and validation of the application-specific Access JWT at the Worker. Restrict
alternate routes so Access cannot be bypassed. Separate the publisher, reader
and builder roles; test a reader's refusal on writes and a builder's refusal on
publication. Account/domain and token provisioning belong to the staging plan.
Keep R2 endpoints private, grant no S3 credentials to SDK consumers, and leave
public browsing and browser authentication for separately qualified scope.

No database is needed to make one immutable release visible. A mutable catalog,
cross-publisher quotas, or independently retriable admission can justify D1
later. The edge must reject partial or oversized descriptors, and the publisher
must verify every object before submitting its descriptor. Bind idempotence to
canonical release identity (path map and exact recipe); audit timestamps and
request IDs do not make a retry a different release.

## Publication and reads

1. The native publisher checks the entire original compiler tree against an
   independently supplied raw manifest SHA-256, checks complete inventory,
   normalized relative paths, key/metadata compatibility and size limits, then
   takes ownership of stable upload bytes. No symlinks or partial exports.
2. Upload immutable objects to private R2 using their SHA-256 as names, with
   create-if-absent semantics (including multipart completion if used). Verify
   the actual stored bytes against expected SHA-256 through trusted native
   readback in the first version. Never treat S3 ETag or user-supplied metadata
   as SHA-256. A collision, wrong bytes or missing object blocks commit.
3. A trusted publisher submits a bounded descriptor with the raw manifest
   digest, recipe/provenance and exact path-to-digest/length map. The Worker
   validates schema, allowed paths and identity and conditionally writes one
   release record. **That record is the visibility commit point.** Readers
   never resolve direct object IDs or staged data. The first version trusts
   the authorized native publisher's validation; it does not accept a
   third party's claim that verification happened. Test the largest admitted
   descriptor and request budget rather than fetching every object from the
   Worker in one invocation.
4. The SDK receives the immutable URL and a trusted manifest hash through the
   contract release channel, and verifies using default integrity checks.
   Authenticate before looking up private views; keep shared cache off for
   private traffic at first. Use an authenticated fetch function for Node.
   For browsers, qualify explicit origin CORS and user auth before support;
   never embed a publisher or machine token in client JavaScript.
5. Stream identity bytes from R2 using the digest as the strong HTTP ETag.
   Qualify exact lengths, HEAD, conditional GET and single-byte ranges,
   including matching/mismatching If-Range, 206 and 416. Backend absence is
   an integrity incident; do not regenerate or quietly substitute bytes.
   Missing views and errors are not cached. Evaluate compression or public CDN
   caching only after SDK, range and access tests. Objects larger than a
   plan's cacheable size still need direct streamed delivery.
   [R2 ranged reads](https://developers.cloudflare.com/r2/api/workers/workers-api-reference/) ·
   [CDN cache limits](https://developers.cloudflare.com/cache/interaction-cloudflare-products/r2/)

R2 credentials are privileged: a general write credential can bypass client
conditional writes. Keep it on the trusted publisher host, never in consumers
or build submissions. Separate staging, published data and control bindings;
general build workers have no publish authority. Before onboarding less-trusted
publishers, add scoped staging uploads and a separate verifier/promoter with
exclusive final write authority. Until then no automated GC of committed
objects. Clean abandoned uploads only by ownership and retention policy.
Rollback removes the bad release from discovery and can deny its reads, then
republishes a different digest. Do not overwrite it or promise recall of bytes
already fetched.

## Asynchronous key build

The build request binds source SHA-256, exact ZKIR version, backend executable
and dependency fingerprints, recipe/options, serialization and parameter
digests. Use a unique job identity, one live native builder initially, isolated
scratch storage, CPU/RSS/disk and wall-time limits, and no supplied commands or
URLs. Input is fetched only from authorized staging. A conditional lease carries
a generation token; expiry permits retry, while stale attempts cannot finalize.
Write output under attempt-specific storage, check binary/key identities and
atomically choose the winning result in D1. A lost response can be reconciled by
reading the same job. Conflicting regeneration is a visible identity failure
for the same recipe, never a silent replacement. Publication remains a separate
operation performed by a trusted publisher after verification. If polling
becomes a bottleneck, Queues can wake native pull consumers; delivery is
at-least-once, so retain the D1 lease and idempotence rules.
[Queue delivery](https://developers.cloudflare.com/queues/reference/delivery-guarantees/) ·
[native pull consumers](https://developers.cloudflare.com/queues/configuration/pull-consumers/)

## Pilot and observability

1. **Local release qualification:** one real JSON 3.1 contract, exact compiler
   bundle and a fresh SDK consumer; proof, verification and negative controls.
2. **Hosted publish and serve:** private staging deployment, one trusted
   publisher, real SDK HTTPS fetch; interrupted upload and retry, duplicate
   commit, tampered object or manifest, auth isolation, range/slow transfer
   and genuine proof checks. Confirm storage, operation and download cost
   before exposing another workload.
3. **Native build API:** measure keygen wall time, peak RSS/disk/SRS and output
   bytes first. Then implement leases, quota and retries; exercise crash,
   stale completion, duplicate request, build failure and successful recovery.

Record request/release/job IDs, phase, sizes, durations, status, and retry
reasons; no source text, credentials, signed URLs or proof inputs in logs.
Watch publish/fetch success and latency, integrity refusals, orphan growth,
R2 operation counts and stored bytes, native job wait/compute/RSS and estimated
monthly spend. An integrity mismatch pages the operator and blocks promotion.
R2 Standard costs scale with stored bytes and Class A/B requests; R2 direct
egress is free but Workers, compute, observability, and external runner
traffic have separate costs. [R2 pricing](https://developers.cloudflare.com/r2/pricing/) ·
[Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/)

## Design review receipt

The local Pi Cloudflare specialist completed a bounded read-only design pass:
27.935 seconds, 2 turns, 3 tool calls, no tool errors. It recommended private
R2, streamed gateway reads, separate native generation, D1 and Queues. This
proposal keeps the gateway/builder boundary but defers D1 to build state and
Queues to an observed scheduling need. Operator review checked the platform
assumptions against the linked official sources; the Pi result is not a cloud
test or a compatibility receipt.

Deployment needs an explicit target account/environment/domain, approved
resource and cost bounds, and rollback. No account, DNS, bucket or secret
changes are part of this design.
