# Delivery and SDLC

This is the Forge delivery standard. A workflow file, a passing command, a
completed model process and an accepted delivery are different facts. The
[live gates audit](github-gates.md) records which parts GitHub currently enforces.

## Work states

`Backlog → Ready → In progress → In review → Done`

Use **Blocked** for a concrete missing dependency and **Awaiting approval** for
an actual owner decision. GitHub issues/project track the delivery; OpenSpec and
exact source/check/review receipts establish its evidence. Done records acceptance
for the stated scope. It must not be used to imply a merge, hosted deployment or
release that did not occur.

1. Start with a real, relevant issue in `betsudo/forge`. A PR has a standalone
   `Refs #N` line naming its primary issue. Every commit also references a real
   same-repository issue; issue existence is checked automatically, relevance is
   reviewed against the contract.
2. Freeze acceptance criteria and non-goals. Behavioral changes need an OpenSpec
   proposal/design/scenario/task contract before implementation. Documentation
   changes state their scope and applicable checks; they do not invent product
   qualification.
3. One source writer uses a linked `codex/issue-N-description` worktree. The
   qualified local harness uses a cooperative claim, exact source candidate,
   finite task window and explicit call/output/repair budgets. One backend
   generation runs at a time. This is coordination, not same-user isolation.
4. Implement and run the narrow checks that establish the changed behavior.
   Artifact changes require the applicable actual proof/assertion/negative and
   recovery controls; warm cache is not permission to skip consumer proofs.
5. Create Conventional, configured GPG-signed commits with author-matching DCO,
   standalone issue references and `Assisted-by: AI` when applicable. Signing
   failure blocks publication; do not invent another identity or unsigned fallback.
6. Freeze the exact candidate for independent review using the
   [findings-first template](factory/pr-review-template.md). Bind head/base/merge
   base, issue/contract/config, test/artifact identity and limitations. Keep prior
   rejected verdicts and failure costs. Changed source or integration premises
   require scoped re-review, not relabeling old evidence.
7. Publish the [canonical effort report](factory/metrics.md) under the issue
   through the authorized operator, and under the PR once it exists. Count unique native leaf identities
   once across summaries/parents/children. Process completion is not acceptance.
8. When publication is authorized, open a **draft PR** with its issue, validation,
   reviewer evidence and limits. Promote or merge only under the applicable owner
   authority and live enforced gates. Review and source pushes do not themselves
   authorize deployment, release or credential changes.
9. Close scope with updated docs, resource cleanup/defer and an accepted exact
   delivery identity. Retain needed source/receipts and active owner services;
   remove only owned inactive rebuildable outputs. Private notes are not runtime
   dependencies. No persistent factory supervisor is enabled by this standard.

## Review evidence

A complete first review includes findings, reviewed state, acceptance-criteria
and definition-of-done tables, actual validation, effort provenance and a scoped
verdict. Re-review records changed rows, finding dispositions, old/new heads and
affected reruns. `PASS` is scoped; `HOLD` means a required gate is unresolved;
`NO_VERDICT` means no usable reviewer result. Do not equate any verdict to merge
or deployment authorization.

Independent chats share the owner's GitHub account today. Their independent
source reviews are useful engineering evidence, but do not become a distinct
GitHub approver account. GitHub does not let PR authors approve their own PRs.
A mandatory independent-account approval would introduce an explicit separate
reviewer dependency. Choose that operating policy before enabling it; never
relax a gate or reuse credentials silently to make a run pass.

## Measurements

Record requested, configured and observed model/provider/effort separately.
Unknown observations stay unknown. Keep input/output/cache-read/cache-write
buckets separate; do not infer price, human effort or whole-issue duration from
model usage. Phases may overlap. Preserve failed, cancelled and rejected history.
The normalized report is not an authentication authority: the operator must
verify actual Git/GitHub state and raw receipt identity before publishing.

For this documentation/audit task, no Pi invocation, proof or build qualification
is required. Source checks and reviewer activity are recorded with their real
measurement scope; unavailable chat/model usage is not reported as zero tokens.

See the [contribution rules](../CONTRIBUTING.md) and
[prepared quality policy](ci-quality-gates.md). The closed H01–H03 harness and
MVP runtime are locally qualified; this documentation-only PR does not publish
those scripts. The source-availability table in the [documentation home](README.md)
is the authority for which commands exist on the published baseline.
