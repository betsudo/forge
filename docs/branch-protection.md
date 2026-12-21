# Branch protection and ownership

Owner-selected configuration for [#73](https://github.com/betsudo/forge/issues/73),
with integrity availability tracked in [#74](https://github.com/betsudo/forge/issues/74).
The owner explicitly selected **zero required approvals** on 2026-12-14 because
Forge currently has one active developer. Current main API readback on2026-12-21
requires eight integrity/quality/security contexts. The checked-in ruleset JSON
records the earlier two-check baseline; do not reapply it over the stronger live
configuration. Actual applied IDs/checks are recorded on the issues and PR after
API readback. A checked-in JSON file alone enforces nothing.

## Protected targets

| Setting | Default branch (currently `main`) | `release/*` |
| --- | --- | --- |
| Pull request required | Yes | Yes |
| Required approving reviews | 0 | 0 |
| Required code-owner / latest-push approval | No / No | No / No |
| Dismiss stale approvals | Yes, if optional approval exists | Yes, if optional approval exists |
| Resolve review conversations | Yes | Yes |
| Required status checks | Integrity, quality and six security contexts listed below | Integrity and quality baseline |
| Expected producer / strict current base | Actions15368; overall CodeQL57789 / Yes | Actions15368 / Yes |
| Signed commits | Required | Required |
| Force pushes / branch deletion | Blocked / Blocked | Blocked / Blocked |
| Configured bypass actors | None, including no admin bypass | None |
| Merge method | Merge commits | Merge commits |
| Linear history / merge queue | Disabled / Disabled | Disabled / Disabled |

Main uses `~DEFAULT_BRANCH`, so it follows a later default-branch change. The
literal release target is `refs/heads/release/*`, exactly one component after
`release/`; nested or differently named branches are not covered. No release
branch currently exists. Feature branches remain usable for normal iteration.

The required-status creation exception is enabled so a new protected branch
can be bootstrapped. This **only waives status checks on creation**; it does not
restrict the initial tip to an accepted commit or prove PR/DCO/issue/review
acceptance. Selecting an already accepted signed base is an operator protocol,
not a server-enforced ancestry whitelist. The signature rule is separate.
Existing protected branches and subsequent updates require the declared gates.

Main's eight required contexts are `PR integrity gate`, `Forge quality gate`,
`CodeQL`, `CodeQL (javascript-typescript)`, `CodeQL (python)`, `CodeQL (actions)`,
`Dependency review` and `Forge credential patterns`. The release template retains
the two aggregate contexts; inspect effective API rules before branch creation.
Optional `real-proofs`,
path-filtered native installer, manual Passport/Pages jobs and merge-group checks
are not universally required. This avoids absent-job lockout and does not
turn a skipped optional proof into actual cryptographic evidence. Merge commits
preserve reviewed source signatures; a newly generated merge commit needs its
own applicable metadata/signature verification. No queue is enabled without
`merge_group` qualification; no incompatible linear-history rule is enabled.

## CODEOWNERS and access

[CODEOWNERS](../.github/CODEOWNERS) assigns the two currently verified repository
administrators, `@yshyn-iohk` and `@patextreme`, to every path, including new files,
the ownership file, CI, policy, compatibility pins and proof controls. This
records current maintainership, not an assertion that both develop each area.
No team, new collaborator, credential or permission grant is created.

The catch-all covers future paths; the last matching line replaces an earlier
owner list. Both owners appear on every explicit line, so no path becomes
ownerless. If approval were later required, either listed owner would satisfy
that ownership requirement; GitHub does not allow PR authors to self-approve.
The selected configuration does not require either owner's approval.

Code ownership routes reviews but is not an enforced independent-review gate.
Independent exact-source review, issue relevance, metrics and sensitive-change
authority remain delivery-process obligations. No trusted automated
independent-review status exists here. Draft PRs do not auto-request owners;
GitHub uses CODEOWNERS on the PR base, so the file becomes effective only after
integration into that base. Existing release branches would need their own copy.

Public visibility grants read/fork access, not repository write or merge rights.
Outside contributors may open PRs; they cannot push or merge into this repository
without an explicit access grant. The existing permission list is preserved.
Zero approvals do not mean anonymous writes: PR/check/signature/conversation
requirements and GitHub's permission checks still apply to protected updates.
Signatures identify signed commits; they are not a trusted-maintainer allowlist.
Likewise App binding identifies GitHub Actions, not a workflow implementation.
Review workflow changes as trusted-policy changes; never execute untrusted PR
code inside the metadata workflow or treat actor permissions as code review.

## Integrity workflow event policy

The [event-policy payload](../.github/governance/pr-integrity-event-policy.json)
allows only `pull_request_target` for exactly `.github/workflows/pr-integrity.yml`.
It contains no wildcard workflow condition, actor override, dependency rule or
change to `GITHUB_TOKEN` permissions. The existing workflow checks out the exact
event base with credentials disabled and runs its read-only metadata verifier.
It does not build, cache or execute PR code. Other workflows retain default event
protections and existing action-source/token policies. Do not blanket-enable
this privileged event or use an unsafe PR checkout to resolve a failing gate.

## Apply, verify and roll back

The tracked [main](../.github/governance/main-ruleset.json) and
[release](../.github/governance/release-ruleset.json) payloads use named repository
rulesets and empty bypass lists. The event policy and rulesets must be applied
by an authorized administrator; source publication is not policy application.

1. Capture current repository/organization applicability, rule payloads,
   collaborators and exact source. Refuse concurrent changes rather than replace
   someone else's settings.
2. Independently review the exact JSON, ownership bytes and authority. Apply only
   the narrow event policy; GET its exact workflow path, event and rule set.
3. Publish a signed, issue-linked governance PR and observe **actual current**
   integrity and quality jobs before making them mandatory. Record head/base and
   checked-out integration scope; startup failure is not a verifier verdict.
4. Apply selected main/release rules. GET the created IDs, target patterns,
   strict expected-App contexts, review flags, signatures, deletion/force rules
   and empty bypass lists. Validate CODEOWNERS errors/owners on the published ref.
5. Integrate only the reviewed governance PR through normal enforced rules when
   its CI is current, then validate base CODEOWNERS and the resulting signed
   merge metadata. Do not merge unrelated application or documentation history.
6. Retain the pre-state and applied IDs. Roll back only task-owned settings after
   checking their current state, using the exact previous payload or deleting
   only newly created IDs. Administrators can edit policies; an empty bypass list
   does not prevent administrative policy changes. Do not silently relax a gate
   merely to merge.

Readback and a permitted normal PR integration demonstrate applied settings.
No destructive force-push/deletion attempt is needed or claimed. The real
future release-branch matching/creation exception is documented, not qualified
by creating an unneeded release or deleting another operator's branch.

[GitHub protected branches](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches) ·
[CODEOWNERS](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/about-code-owners) ·
[Actions event policies](https://docs.github.com/en/rest/actions/policies?apiVersion=2026-03-10).
