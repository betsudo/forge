# Forge source review evidence

Adapted from the coordinator-reviewed [issue62 template](https://github.com/betsudo/forge/issues/62#issuecomment-7604992106). Findings lead; fill only evidence actually inspected. For local-only delivery, PR, merge base and CI are N/A with explicit reason. A new source head needs its own review.

## Review: <PASS | REQUEST_CHANGES | HOLD | NO_VERDICT>

### Findings
<Confirmed findings, highest severity first, or "None confirmed.">
For each: stable ID, severity, file:line, violated criterion/invariant,
concrete failure path and impact, smallest correction, verification,
and disposition. Keep follow-ups, duplicates and limitations separate.

### Reviewed state
- Repository / PR / primary issue: <links; verify issue is real and relevant>.
- Head: <full SHA>; base: <branch>@<full SHA>; merge base: <full SHA>.
- Scope: <source diff | current-base integration | local checks | CI | runtime>.
- Reviewer / date / requested model and effort: <measured identity or unavailable>.
- OpenSpec / acceptance contract: <links and exact candidate identity>.

### Acceptance criteria
| ID | Criterion | Status | Evidence | Limits |
| --- | --- | --- | --- | --- |
| AC-1 | <observable requirement> | <satisfied / partial / unsatisfied / not-verifiable> | <diff, command, test or artifact> | <what it does not prove> |

### Definition of done
| Gate | Status | Evidence / exception |
| --- | --- | --- |
| PR and authored commits link verified same-repository issues | <status> | <refs and relevance> |
| Conventional commits, matching DCO, verified OpenPGP, AI attribution | <status> | <local or GitHub verification scope> |
| Scope, architecture, non-goals and compatibility preserved | <status> | <inspected boundaries> |
| Meaningful success and failure tests cover changed behavior | <status> | <commands, exact head/artifacts, outcomes> |
| Actual proof/verification/negative controls where required | <status or not applicable with reason> | <qualified profile/platform, no cached outcomes> |
| Operations, resource bounds, recovery and rollback assessed | <status> | <tests and owned-resource disposition> |
| Docs and changelog updated where relevant | <status> | <paths or reason not applicable> |
| Independent review and finding dispositions complete | <status> | <review links; follow-up issue links> |
| Candidate-bound metrics published to PR and issue | <status> | <report links, measurement coverage> |
| Required CI / integration gates for intended delivery scope | <status> | <exact-SHA run links; pending/skipped is not passed> |

### Validation and effort evidence
- Ran: <named commands, outcome, measured duration, exact source/artifacts>.
- CI: <exact-head state and queue/execution duration, or not run/unavailable>.
- Metrics: <report link; phase scope, Pi versus coordinator coverage,
  requested models/efforts, rounds/turns/tools/errors, separately reported
  token buckets, retries/cancellations, resource disposition>.
- Unknown measurements stay unknown; phases may overlap. No inferred cost,
  human time, historical zeroes or duplicated parent/child telemetry.
- Security/privacy and non-goal checks: <findings or explicit bounded assessment>.

### Verdict and remaining gates
- Verdict: <scoped result and reason>.
- Follow-ups / owner decisions: <real issue links or none>.
- Unverified: <platforms, cloud, native artifacts, performance, publishing etc.>.
- Stale when: <head/source changes; changed base/integration premise;
  changed contract/config/artifacts or superseded evidence>.
- This verdict does not itself authorize merge, deployment or release.

For re-review: link the previous verdict and old/new exact heads, show finding
dispositions and changed AC/DoD rows, and rerun checks whose premises changed.
Retain the prior verdict as history; do not silently relabel it as current.
