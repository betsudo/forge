# GitHub gates and branch-protection audit

**As of 2026-12-11.** Read-only audit for [#72](https://github.com/betsudo/forge/issues/72).
Audited remote default `main`: `1c11aa053ba5dc5f24464425c0d84b934d38d123`.
Independent Engineering and Cloudflare audits inspected live settings, immutable
workflow/policy source and actual run records. This documentation change applies
no branch protection, ruleset, permission, workflow or merge-setting mutation.
The [safe evidence summary](evidence/github-gates-20261211.json) binds the audit.

## Findings and disposition

| Priority | Finding | Disposition |
| --- | --- | --- |
| P1 / GATE-1 | Main has no enforced PR, review, status-check or signature gate | [#73: activation proposal](https://github.com/betsudo/forge/issues/73); separate authorization and review-mode decision |
| P2 / GATE-2 | Integrity runs are blocked before jobs by GitHub's default public-repository event policy | [#74: restore availability](https://github.com/betsudo/forge/issues/74); annotation diagnosis added below |
| P2 / GATE-3 | New local MVP tests are not selected by the default check entry/workflows | [#75: product-publication coverage](https://github.com/betsudo/forge/issues/75); local qualification remains valid, implementation remains unpublished |
| P3 / GATE-4 | Old quality-policy opening said workflows were not published | Corrected by this documentation change; workflow availability and merge enforcement now separated |

## Live controls

| Control | Observed state | Consequence |
| --- | --- | --- |
| Classic main protection | `protected=false`; protection GET returned explicit `404 Branch not protected`; GraphQL rule null/count0 | No classic required gate |
| Effective main rules and repo/inherited rulesets | Empty readable API results | No active effective main rule observed |
| Organization-wide ruleset inventory | `403` with plan/visibility restriction | Inventory remains unknown; do not infer every organization policy is absent |
| Required PR/reviews/checks, expected App, strictness | None under main policy | Workflow checks do not currently block an otherwise permitted push/merge |
| Signed commits, stale/last-push/codeowner/conversation, force/delete, queue | Not enabled by main rules; no CODEOWNERS file | These intended delivery policies are not server-enforced |
| Bypass actors | No active rule/bypass list to inspect | Do not describe this as an effective no-bypass policy |
| Merge/rebase/squash and auto-merge | All enabled; automatic branch deletion enabled; update-branch disabled | Merge method must be selected deliberately to preserve reviewed signed history |
| Actions action-source settings | Repo/org enabled; all actions allowed; no SHA-pinning mandate | Inspected workflow references are pinned, but settings alone do not mandate future pins |
| Event-trigger policy | Public run annotations block `pull_request_target` under the default policy | Action-source permission does not imply this trigger is allowed |
| Token/review defaults | Repo/org default token read; workflow review approval disabled; first-time fork contributor approval | Useful defaults; each workflow's own permissions still require review |
| Web commit signoff | Enabled | A signoff checkbox is not DCO relevance, OpenPGP or merge enforcement |

GitHub public repository protection is available without relying on an
organization-wide ruleset upgrade. Effective rule results matter alongside
classic protection; organization inventory visibility is a separate observation.
[Protected branches](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches) ·
[Rulesets](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/about-rulesets).

## Configured workflows versus enforced gates

All five workflow files and the integrity/commit policy scripts/tests are identical
between audited remote main and accepted local `35e4ef3`. New local harness and
MVP runtime/test files are a separate unpublished delta.

| Workflow / emitted context | Trigger and actual contract | Currently required by main? |
| --- | --- | --- |
| [PR integrity / `PR integrity gate`](../.github/workflows/pr-integrity.yml) | `pull_request_target`: opened/reopened/synchronize/edited/ready_for_review; exact trusted-base verifier, read-only API permissions, no PR code execution | No |
| [Local-contract checks / `checks`, `Forge quality gate`](../.github/workflows/ci.yml) | Ordinary PR, main push, manual dispatch; ordinary checks must succeed, including no cancelled/skipped ordinary success substitute | No |
| Same workflow / `real-proofs` | Only explicit manual `real_proofs=true`; quality requires proof success if requested, otherwise requires that optional job skipped | No; green ordinary quality is not evidence this job proved anything |
| [Native installer / `installed-x86_64`](../.github/workflows/qualify-linux.yml) | Path-filtered PR workflow; explicit PR-head native installer/proof/recovery scope | No; absent for unmatched changes, not included in quality aggregate |
| [Passport / `passport`](../.github/workflows/passport-linux.yml) | Manual only, exact compiler/parameter inputs, separate real qualification | No |
| [Pages / `build`, `deploy`](../.github/workflows/pages.yml) | Manual only; build precedes Pages/OIDC deploy | No; zero observed runs and `has_pages=false` |

Ordinary PR quality checkout uses the default GitHub PR merge ref, whereas the
installer explicitly checks out the PR head. A run's API `head_sha` alone does
not prove the actual checked-out integration commit. Retain the checked-out SHA
and base/merge premises when using CI as review evidence.

The integrity policy checks a conventional PR title and every one of 1–250
commits: standalone same-repository actual issue references, conventional subject,
author-matching DCO and GitHub-valid verified OpenPGP. No bot or merge exemption
exists. It rechecks live head/base/metadata; issue relevance, acceptance criteria,
independent review, metrics and AI attribution remain operator/reviewer checks.
A green integrity status does not establish those separate facts.

The local default `scripts/check.sh` selects H01–H03 tests but not the new
`integration/local-mvp` Python/Node/Miniflare tests. No current workflow selects
that lane; installer path filters omit it. This matters before future product
publication and continuous-gate claims. It does not undo the current exact local
Docker/DID proof acceptance, and the documentation PR does not introduce that code.

## Observed executions

- [Main push48664676453](https://github.com/betsudo/forge/actions/runs/48664676453):
  actual remote head `1c11aa0`; `checks` and `Forge quality gate` succeeded,
  optional `real-proofs` skipped. Integrity does not trigger on push.
- Latest 11 PR-integrity metadata events on 2026-12-11, including
  [48679262081](https://github.com/betsudo/forge/actions/runs/48679262081), ended
  `startup_failure` with zero jobs/check-runs. REST did not expose a cause
  during the original read-only snapshot. Later public-page inspection of that
  example and [the new documentation PR run48745237868](https://github.com/betsudo/forge/actions/runs/48745237868)
  exposed the same annotation: GitHub's default public-repository Actions event
  policy blocks `pull_request_target`. This is a startup-policy restriction, not
  an issue/GPG verdict from the verifier. Other historical runs were not each
  reopened; their identical cause is not independently asserted.
- PR49 at `f7a86b93633dddc0e10d42ca751622dedf7cf8cc` had historical green
  integrity/quality/installer checks against an older event/base and zero reviews;
  it remains draft. These are not current-main integration approval.
- [PR52 integrity run42265961643](https://github.com/betsudo/forge/actions/runs/42265961643)
  did execute and rejected a missing standalone PR-body issue reference, while
  quality/installer succeeded. That historical policy failure is distinct from
  today's startup failures; subsequent body edits require fresh execution.

Independent narrow policy validation passed API/grammar fixtures and all 32
quality-aggregate result combinations with actual shell errexit enabled. No
new native build, proof, hosted rerun, dispatch or settings mutation was performed
for the read-only audit. Raw logs remain private; the summary contains only safe
provenance and observed results.

## Recommended activation sequence

1. Resolve [#74](https://github.com/betsudo/forge/issues/74): review the confirmed
   default event-policy restriction and the separately authorized configuration
   or design change, then qualify a current real integrity job. GitHub documents
   enforcement for affected public repositories from December2,2026. Preserve
   exact trusted-base metadata verification and read-only permissions. Do not
   replace the verifier with PR-controlled code or broadly relax other protections
   to obtain green. This audit applies no Actions event-policy exception.
   See [secure use and default policy](https://docs.github.com/en/actions/reference/security/securely-using-pull_request_target)
   and [Actions policies](https://docs.github.com/en/actions/concepts/about-actions-policies).
2. Review one concrete **repository-level main** policy under
   [#73](https://github.com/betsudo/forge/issues/73): require PRs, healthy exact
   `PR integrity gate` and `Forge quality gate` contexts from GitHub Actions,
   up-to-date branches, signed commits and conversation resolution; block force
   pushes/deletion and make admin/bypass choices explicit. Observed producer App
   is `15368` (`github-actions`); app binding alone does not distinguish trusted
   versus other workflows using that App.
3. Decide review identity before enabling an approval count. All current chats
   use the owner's GitHub account, which cannot approve its own PR. A required
   independent-account approval adds another eligible actor. For minimal-human
   routine work, a future trusted independent-review status check is an alternative
   design; it does not exist today and cannot be claimed as enforced. Sensitive
   changes can retain an owner-review boundary. Never count Pi/chat/Copilot
   comments as a GitHub-required approval.
4. Populate CODEOWNERS with real accepting owners before requiring it. Prefer
   preserving reviewed signed commits; squash/rebase produce replacement history
   needing separate signature/DCO verification. A new merge commit also needs its
   applicable metadata/provenance checks. Do not combine merge-commit delivery
   with an incompatible linear-history requirement.
5. Keep path-filtered installer/manual proof/deployment jobs out of blanket
   required-context lists. If needed, introduce an always-running applicability
   aggregate. Do not enable merge queue before workflows support and prove
   `merge_group`. Otherwise serialize merges and revalidate the current base.
6. Read back effective settings and validate approved blocked/allowed paths on a
   controlled PR, with rollback evidence. Establish new security/coverage gates
   from measured baselines rather than inventing thresholds or exceptions.

[Required-check behavior](https://docs.github.com/en/pull-requests/how-tos/merge-and-close-pull-requests/troubleshooting-required-status-checks) ·
[Approval identity](https://docs.github.com/en/pull-requests/how-tos/review-pull-requests/approving-a-pull-request-with-required-reviews) ·
[Merge queue](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/configuring-pull-request-merges/managing-a-merge-queue).

## Publication and scope

These findings review the observed state; they do not activate the proposal.
[Delivery standard](delivery-sdlc.md), [review template](factory/pr-review-template.md)
and [metrics contract](factory/metrics.md) document the engineering gates.
Current local MVP acceptance and source availability are recorded in the
[documentation home](README.md). Its private source/evidence worktrees, local
tokens and host-specific commands are not published by this documentation PR.
Wiki was enabled in metadata but its authenticated Git endpoint was unavailable;
initialization/access is unverified. Repository Markdown provides the GitHub
entry point without initializing Wiki or deploying Pages.
