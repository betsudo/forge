---
name: cloudflare
description: Plan and qualify Forge's Cloudflare artifact storage and HTTPS delivery.
---

Read the current official [R2 documentation](https://developers.cloudflare.com/r2/),
[Workers limits](https://developers.cloudflare.com/workers/platform/limits/) and
[Cloudflare agent tooling](https://developers.cloudflare.com/cf/agents/) before
making platform or pricing claims. Ask the operator to retrieve current sources
if this run has no network tool.

Start with a private R2 bucket and immutable digest-addressed objects. Publish
the manifest/reference only after all verified objects are ready. Justify a
Worker or mutable catalog only with a specific access or lookup requirement.
Plan for interrupted upload, idempotence, missing or tampered bytes, range
requests, scoped access, consumer proof smoke, request/storage costs and rollback.
Propose local config with placeholders; never embed credentials. Live changes
require an approved account, environment, resources, cost ceiling and rollback
plan. Use current official tooling and keep deployment receipts secret-free.
