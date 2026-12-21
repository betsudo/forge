# ADR0001: share verified identical files behind signed publications

Status: **Proposed**. Scope selected by the owner: byte-identical files only.
Date:2026-12-21. Tracking: [issue110](https://github.com/betsudo/forge/issues/110).
This document does not activate storage changes, deletion or migration.

## Context

Hosted payload keys currently contain the publication metadata hash and file
path (`contract-publications/<publication-id>/<path>`). Publishing identical
compiler output under another account, version or description therefore creates
more physical copies. Original signed metadata, signatures and verification
details are already stored separately in D1. The native cache already uses
content-addressed blobs and checks remaining references during eviction; its
single-host SQLite locking is not a distributed R2 garbage collector.

## Proposed decision

Deduplicate physical files by their **verified actual SHA-256 and byte length**.
Keep each signed publication, publisher identity, version, description, compiler
manifest and logical path unchanged. Share across publishers without transferring
ownership or authority. Public SDK paths continue returning the same exact bytes;
storage locations are internal details.

```mermaid
flowchart LR
  A[Publisher A / signed publication] --> R1[Publication + file path reference]
  B[Publisher B / signed publication] --> R2[Publication + file path reference]
  R1 --> F[One verified immutable payload]
  R2 --> F
```

This is file sharing, not generation reuse. Equal ZKIR bytes do not prove that
keys match across backend revisions, parameters, options or serialization.
Those generation identities remain untouched. Byte-identical files may share
storage without asserting that their surrounding contracts or recipes are
interchangeable. Partly overlapping bundles benefit too: only matching files
share bytes; different files remain separate.

### Publication and access boundaries

- Preserve original raw `publication.json`, its detached signature, GitHub numeric
  identity/fingerprint and compiler manifest hash. Do not rewrite or re-sign
  metadata to encode an internal storage layout.
- Add an internal blob catalog and `(publication_id, file_path)` references.
  Bind each reference to the signed digest/length and a verified immutable
  storage generation/version. Existing old-prefix reads remain supported.
- Each publisher still supplies their own authenticated signed inventory and
  verified bytes. Knowing a digest or finding another account's blob grants no
  publishing right, private-draft access or credential authority.
- No public hash-existence/catalog endpoint or raw bucket URL. Response metadata
  must not reveal another account's private references. Shared public payloads
  and private staging need an explicit isolation policy before implementation.
- Preserve `FetchZkConfigProvider` layout, manifest verification, CORS, immutable
  release URLs and mutable/no-store snapshot pointers. Hash-named historical
  snapshot revisions remain retained and readable when `latest` moves.

### Quotas and measurements

Keep current per-account retained **logical** inventory accounting initially.
Drafts and retained snapshot revisions still count toward50GB. Report physical
unique payload bytes, staging/old-copy overhead and logical inventory separately.
Sharing bytes does not silently grant free quota or change pricing.

For example, ten publications containing the same100MB payload could reference
one100MB stored payload plus ten small metadata/signature sets. This is an
illustration, not measured savings. First produce a read-only inventory report
from actual declared/verified digest-length identities; this research did not
inventory production or measure saved cloud storage.

## Retention and safe deletion

Ship storage sharing first with physical garbage collection **disabled**. There
is currently no hosted product artifact-delete/GC endpoint. Do not turn previous
prototype-prefix cleanup into a shared-blob deletion policy.

Future deletion removes only the authorized publication/reference, subject to an
explicit retention policy. A file stays protected by every retained publication,
historical snapshot, draft reservation and pending or unknown upload/reference
operation. A cached refcount may accelerate queries; actual reference rows and
transactional invariants remain authoritative.

D1 and R2 do not form one transaction. Persist upload/reference reservations
before external writes; verify stored bodies before committing reusable mappings.
A timeout or negative R2 read does not prove an earlier write can no longer
commit. Preserve uncertain operations for reconciliation.

Before later GC, atomically claim an unreferenced generation in D1 and prevent
new attachments to it. Use generation-specific immutable R2 keys or an equally
reviewed fencing protocol: a delayed old deletion must never delete a newly
referenced object at a reused key (the ABA race). Zero-reference queries, a
process-local mutex, age/TTL, prefix listings and unconditional counter decrements
alone are insufficient. Unknown deletes stay quarantined, not automatically
retried against a newly reused key. Prefer retained orphan bytes to lost live data.

## Delivery and acceptance gates

1. Inventory-only savings report; define global public-payload/private-staging
   isolation, reference lifecycle and fail-closed unknown states in OpenSpec.
2. Add verified blob/reference storage behind a controlled rollout. No deletes.
   Preserve old data, public paths, signatures, quotas and backend pins.
3. Validate two-account/partial-overlap/concurrent uploads, bad hashes, unauthorized
   adoption, interrupted writes/replay and snapshot replacement. Read original
   manifest-bound bytes through the real SDK. Independent identity/concurrency
   review precedes activation.
4. Separately design publication deletion and generation-fenced GC. Test last vs
   non-last reference, draft/retained snapshot roots, concurrent publish/delete,
   crash recovery, stale delete, ABA and uncertain upstream outcomes.
5. Migrate additive mappings with readback and rollback compatibility. Reclaim
   old copies only through an independently reviewed dry-run/reachability report
   and an explicitly authorized bounded cleanup. No blanket bucket lifecycle rule.

## Alternatives and consequences

Retaining per-publication copies is simplest but repeats large keys. Whole-bundle
dedup misses partial overlap. Raw-ZKIR-based key substitution changes semantics
and is outside this decision. Internal file sharing offers the intended savings
without changing publisher signatures, but adds catalog/reference and recovery
complexity. Safe deletion is a separate delivery, not a shortcut in this migration.

## Evidence and platform references

- [Current hosted storage](https://github.com/betsudo/forge/blob/95f752125bec9fe6f6f171a29d58109186aefc6b/integration/cloudflare/contracts.mjs#L108)
  and [native reference checks](https://github.com/betsudo/forge/blob/95f752125bec9fe6f6f171a29d58109186aefc6b/src/store.rs#L283).
- [R2 consistency](https://developers.cloudflare.com/r2/reference/consistency/):
  strong reads and conditional puts do not cancel unknown in-flight writes.
- [R2 Worker API](https://developers.cloudflare.com/r2/api/workers/workers-api-reference/):
  object versions and conditional writes; `delete(key)` has no conditional options.
- [D1 batches](https://developers.cloudflare.com/d1/worker-api/d1-database/):
  statements execute together in one SQLite transaction, not across R2 operations.
