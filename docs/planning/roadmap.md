# Forge product roadmap

## Mission

Make it easy for Midnight developers to publish and retrieve the prover and
verifier keys derived from ZKIR, with the compiler artifacts consumers need to
use those keys safely.

## Vision

A developer publishes a circuit release once and shares an immutable reference.
Another developer can use that reference to retrieve the exact compatible
artifacts through the standard Midnight providers, verify their integrity, and
run proofs without coordinating a separate key handoff.

## First goal

Deliver a reliable publish-and-fetch workflow for one explicitly supported
compiler/SDK profile and one real contract. Start with the existing single-owner
CLI and HTTP provider views. Use JSON 3.1 as the initial candidate because Forge
already has compiler and provider qualification evidence for it. Reuse that
evidence as a starting point and qualify the actual release workflow separately.

| Order | Outcome | Acceptance |
| --- | --- | --- |
| 1 | Publish a complete compiler bundle with a documented CLI workflow ([#4](https://github.com/betsudo/forge/issues/4)). | Preserve the original integrity manifest, runtime metadata, exact key bytes and required ZKIR artifacts. Interrupted publication leaves no partially visible release. Republishing identical bytes is safe; different bytes cannot replace an existing immutable reference. |
| 2 | Fetch the release by its pinned manifest digest through the standard Midnight provider ([#4](https://github.com/betsudo/forge/issues/4), [#5](https://github.com/betsudo/forge/issues/5)). | A fresh consumer can retrieve and verify it and execute an actual proof, verification and negative controls. Wrong profile, missing files and tampered bytes fail clearly. Downloads never trigger key generation. |
| 3 | Make it easy to install, operate and recover ([#11](https://github.com/betsudo/forge/issues/11), [#48](https://github.com/betsudo/forge/issues/48)). | Document installation, publication, consumer setup and retry in one walkthrough. Exercise slow or interrupted transfers and a successful retry; record the exact supported platforms and profiles. |
| 4 | Choose the smallest hosted delivery design that meets publisher and consumer needs ([#8](https://github.com/betsudo/forge/issues/8)). | After the publish-and-fetch workflow is qualified, evaluate authenticated publishing and immutable HTTPS object delivery with measured transfer and storage costs. Hosting is a future delivery step, not an existing public service or deployment approval. |

Measure success by whether a publisher and a fresh consumer can complete the
documented flow, obtain the same verified artifacts, and recover from failures.
Keep key generation available through pinned official tooling; keep proof
generation, verification and application assertions with the consumer.

The [proposed Cloudflare architecture](cloudflare-distribution.md) separates
trusted publication, provider serving, and native key builds.

## Scope decision

CI acceleration is removed from the roadmap. The owner reported that a separate
Compact CI experiment did not deliver a net speedup. This records the product
decision; it does not claim that every workload has been measured. The old
reporting, cache-transport and Passport trial work ([#2](https://github.com/betsudo/forge/issues/2),
[#9](https://github.com/betsudo/forge/issues/9), [#10](https://github.com/betsudo/forge/issues/10))
is historical, with no new trial planned. Existing cache and snapshot tooling
remains available for local reuse and recovery. CI still validates Forge
releases and behavior. Proof-response caching, changes to Compact, and a
multi-tenant registry are outside this delivery goal.
