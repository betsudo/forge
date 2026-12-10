# Forge session handoffs

The owner creates the two sessions. This architect session coordinates the
backlog, acceptance and interfaces and uses the Pi harness for bounded work.
The engineer and Cloudflare sessions must claim a non-overlapping card, exact
base and isolated worktree before editing. Do not start a second F01 writer.

Suggested Codex settings (2026-12-10; subject to account availability):
forge-engineer: GPT-6.2 Sol, high; use medium for narrow tests/docs and escalate
to GPT-6.2 Astra/high for disputed identity/concurrency defects.
forge-cloudflare: GPT-6.2 Sol, high for storage/auth/infrastructure design;
medium for routine configuration; Astra/high for a difficult security decision.
These are role recommendations, not changes to the pinned Pi provider/model.
Official source: https://learn.chatgpt.com/docs/models .

## forge-engineer starter
Read AGENTS.md, CONTRIBUTING.md, docs/factory/backlog.md and the active
hosted-publish-build-serve OpenSpec. Coordinate F01 with forge-architect; it may
already be implemented in this iteration. Read its signed head and evidence
before claiming another card. Use the Pi developer and separate reviewer, Nix,
one isolated codex/ worktree and signed DCO commits. Keep actual proofs running,
Compact and shared caches unchanged. No push, merge or deployment in this scope.
Report exact base/head, commands, findings, resource ownership and next step.

## forge-cloudflare starter
Read the same contract plus docs/planning/cloudflare-distribution.md and the
tracked Cloudflare skill. Claim F02 only after F01's interface is accepted.
Work separately on local infrastructure design/configuration and adapter tests.
Preserve private R2, descriptor visibility, no overwrite and role-separated
access. Check current official limits/tooling. No resource creation, DNS,
credential changes, deployment or push. Prepare exact staging plan, cost bounds,
checks and rollback for owner authorization. Return a recoverable handoff.

When the owner has created these sessions, record their actual thread IDs;
do not guess them or dispatch to similarly named unrelated sessions.
