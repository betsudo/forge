# Design and sequencing

The architecture is docs/planning/cloudflare-distribution.md. Reuse local
publish-view, verify-view and authenticated serve rather than implement a second
artifact store. Preserve the existing synchronous /v1/bundles contract.

F01 first makes the existing local workflow repeatable and records current
evidence: exact official Compact 0.35.0 JSON3.1 Counter fixture, original compiler
manifest/runtime metadata, independently pinned digest, Node and Fetch provider
integrity, genuine proof/negative controls and corruption refusal/recovery.
Existing check-provider-view-adapter.py covers those operations; reuse it where
possible. Publication gaps may be filled locally, without adding cloud adapters
or changing Compact. Counter qualification is not full Passport or arbitrary
contracts. A documentation/qualification slice is valid when existing production
code already satisfies the behavior: do not create redundant wrappers.

F02 then makes an equivalent private cloud release flow: native publisher owns
stable verified bytes, conditional R2 object creates, immutable descriptor commit
point, authenticated Worker reads and no discovery of staged objects. The single
trusted publisher is an explicit trust assumption. Never infer stored-byte
integrity from an R2 ETag or caller-provided digest metadata.

F03 qualifies SDK HTTPS/auth/range/slow-transfer paths on the exact staging
deployment. A separately authorized deployment plan is required; local checks
cannot establish hosting behavior.

F04 adds D1 jobs and one bounded native Linux builder, fenced leases and
idempotence. A generated artifact set is not a compiler release. No metadata
fabrication, automatic publication, shared default cache or multi-tenant registry.
No immediate queue, database, Docker image or worker is needed for F01.
