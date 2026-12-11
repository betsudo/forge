# Forge documentation

Forge publishes and retrieves verified prover/verifier keys and ZKIR artifacts.
The native CLI and HTTP API share the same content-addressed cache and SQLite
metadata. Cache hits verify artifact bytes; application proofs and assertions
still execute. Forge does not store successful test outcomes as acceptance.

## Start here

| Need | Guide |
| --- | --- |
| CLI commands and supported profiles | [Repository README](../README.md) |
| Native API, auth and lifecycle | [HTTP guide](http/README.md) and [OpenAPI](http/openapi.json) |
| Local Docker Worker/R2 and DID circuit artifacts | [Local MVP operating guide](local-mvp.md) |
| How work reaches review and acceptance | [Delivery and SDLC](delivery-sdlc.md) |
| Exact-source findings and review evidence | [PR review template](factory/pr-review-template.md) |
| Time, effort and token measurement rules | [Metrics contract](factory/metrics.md) |
| Live GitHub controls and proposed changes | [GitHub gates audit](github-gates.md) |
| Compatibility and official pins | [Compatibility](compatibility.md) |
| Recovery | [Recovery guide](recovery.md) |
| Roadmap | [Product roadmap](planning/roadmap.md) |

## What is available where

As audited on **2026-12-11**:

| State | Identity | Meaning |
| --- | --- | --- |
| Published main | `1c11aa053ba5dc5f24464425c0d84b934d38d123` | Native CLI/API and checked-in workflows; protections are a separate live setting |
| Accepted local MVP implementation | `8216e32dae1447da22b0189ebe359fe5fb39f1ff` | Actual Docker Worker/local R2, publisher and owned lifecycle; local delivery |
| Separate signed local docs delivery | `35e4ef33c47cd5937e2a40f3316c85783ccd4065` | Same protected implementation bytes with evidence/index/operating documentation |
| This documentation PR | See the PR head | Documentation only; does not promote the unpublished implementation or activate settings |

The local acceptance exercised all 12 DID v0.7.0 circuit artifact lifecycles,
then cold/warm/recovered downloaded-artifact execution with 15 assertions,
3 fresh proofs, 3 verifications and 6 negative controls. Native Forge and DID
execution ran in Linux ARM64 Docker; proof generation used the pinned Nix macOS
host helper. This is circuit prover/verifier artifact qualification, not DID
identity-secret custody, a full transaction suite or a hosted deployment.

[Local acceptance](https://github.com/betsudo/forge/issues/66#issuecomment-7609915538) ·
[Scoped independent review](https://github.com/betsudo/forge/issues/66#issuecomment-7609684574) ·
[Measured effort](https://github.com/betsudo/forge/issues/66#issuecomment-7609666125) ·
[Project dashboard](https://github.com/orgs/betsudo/projects/1).

Full compiler views/large streaming remain [#58](https://github.com/betsudo/forge/issues/58);
Pi task-completeness tuning remains [#70](https://github.com/betsudo/forge/issues/70).
Cloudflare account keys are not needed for the demonstrated local MVP.

The older documentation-site link in the README is historical. This repository
reported `has_pages=false` during this audit; no Pages or Cloudflare deployment
is created by this documentation change. Read these Markdown guides directly on
GitHub. Private machine paths, credentials and raw transcripts are not published.
