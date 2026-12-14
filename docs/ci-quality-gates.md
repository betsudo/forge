# Review and CI quality gates

The workflows are present on published main and have executed in GitHub.
As audited on 2026-12-11, main has no effective branch protection or required
checks; recent integrity startup failures are also unresolved. The settings
below describe the intended activation policy, not current enforcement.
See the [timestamped live audit](github-gates.md). This documentation change
does not change repository settings.
Inspired by midnight-did at revision `4e7f6b0f69bf4e2c8506a9693f8d0c3dfe68e550`:
[trusted-base integrity](https://github.com/midnightntwrk/midnight-did/blob/4e7f6b0f69bf4e2c8506a9693f8d0c3dfe68e550/.github/workflows/pr-commit-integrity.yml),
[PR checks](https://github.com/midnightntwrk/midnight-did/blob/4e7f6b0f69bf4e2c8506a9693f8d0c3dfe68e550/.github/workflows/pr-check.yml),
[quality](https://github.com/midnightntwrk/midnight-did/blob/4e7f6b0f69bf4e2c8506a9693f8d0c3dfe68e550/.github/workflows/quality.yml).

## Mandatory checks after activation

**PR integrity gate** requires a conventional PR title; an explicit `Refs #N`,
`Fixes #N`, `Closes #N` or `Resolves #N` line in PR body and every commit; a real
same-repository issue (not a PR or transferred issue in another repo); conventional
subjects; matching author name/email DCO; GitHub-reported valid verified OpenPGP
signatures on every commit. No bot/merge exemption. Use `git commit -S -s` and
include `Assisted-by: AI` when applicable. Keep PRs under251commits so no commit
is silently omitted. A reviewer must still assess issue relevance and spec scope.

Types: feat, fix, docs, test, refactor, perf, build, ci, chore, style, revert.
Optional lowercase scope, optional breaking `!`, nonempty subject.

**Forge quality gate** aggregates existing locked Nix builds, formatting/Clippy,
profile/spec/docs checks, Rust tests, Python failure/e2e controls and new workflow
lint/policy tests. Failed, cancelled or skipped ordinary checks cannot pass.
Explicitly requested real proof runs must also pass; expensive proof qualification
remains manual. Static checks or cache hits never substitute for proofs/assertions.

## Trusted-base boundary

The integrity workflow uses `pull_request_target` with read-only contents/PR/issue
permissions. It checks out only the exact event base SHA without credentials and
runs only its verifier. PR input enters environment/API fields, never shell code.
It never builds, installs, caches, downloads PR artifacts or executes PR code.
Live head, base and metadata are rechecked to refuse stale results. Quality runs
separately under `pull_request` with read-only permissions and no credentials.
Actions are pinned by SHA. GitHub's signature verification is the authority here,
not an independent GPG key allowlist. DCO is an attestation, not legal verification.

## Owner activation and repository rules

Historical bootstrap boundary: the original introduction PR could not run the
new verifier from its older trusted base. The verifier is now on published main;
the live audit now records a default Actions event-policy restriction from
run annotations. Never work around
the trusted-base boundary by executing PR code in the target workflow.
After resolving the live audit and authorizing activation, review main rules:

1. Require PRs. Choose the independent-review identity policy in
   [#73](https://github.com/betsudo/forge/issues/73) before requiring an approval
   count. A distinct eligible account is needed for required GitHub approval;
   current same-account chats cannot supply it. Stale-approval dismissal and
   latest-push approval apply to that selected approval mode. A future trusted
   independent-review status is an alternative design, not an existing gate.
   Assign accepting owners/teams to CODEOWNERS before requiring their review.
2. `PR integrity gate` and `Forge quality gate`, from GitHub Actions; require
   branches up to date. Optional manual proof jobs are not permanently required.
3. Signed commits; no force pushes or deletion; rules apply to admins with minimal
   bypass actors. Review Actions/token/fork-approval settings too.

No merge queue or remote settings are configured here. Prefer delivery preserving
reviewed signed commits and DCO. Squash/rebase can create new commits: verify their
signatures/trailers separately. Dependabot proposals do not bypass policy; a human
provides reviewed, issue-linked signed delivery when bot metadata is insufficient.
Never auto-merge compiler/crypto updates without exact qualification.

## Validation and subsequent security gates

`./bootstrap.sh --check` includes policy negative controls and actionlint. Fast checks:

```sh
./bootstrap.sh -- node scripts/test-commit-policy.mjs
./bootstrap.sh -- node scripts/test-pr-integrity.mjs
./bootstrap.sh -- actionlint
```

Dependency updates cover Actions, all three Cargo graphs and test-only SDK npm.
Nix locks still require reviewed explicit updates. No hosted check or advisory
audit ran for this increment. Advisory auditing, secret scans, coverage thresholds,
fuzzing and release provenance should establish baselines for the pinned official
graphs before becoming gates. Do not invent coverage targets or blanket advisory
exceptions. These review gates do not establish release readiness.

## Reviewed Action cohort (#41)

The dependency delivery consolidates bot proposals #16–#19 with owner-signed,
issue-linked history. All current workflow references, including Passport,
use official immutable commits:

| Action | Version | Commit |
| --- | --- | --- |
| actions/checkout | 7.0.1 | 3d3c42e5aac5ba805825da76410c181273ba90b1 |
| actions/upload-artifact | 7.0.2 | cf430e030ddbb5b0abf93d22962f4752f3646cd9 |
| actions/deploy-pages | 5.0.1 | 368f82528645a54fb793d4d04e342629a3f51346 |
| actions/upload-pages-artifact | 5.0.0 | fc324d3547104276b827a68afc52ff2a11cc49c9 |

Official tag-to-commit and action.yml metadata were checked through the GitHub
API on 2026-10-18. JavaScript actions use Node 24 on hosted ubuntu-24.04; Pages
upload is composite and internally pins upload-artifact 7.0.0. Direct artifact
uploads explicitly retain archive:true, existing names/paths/retention and each
existing hidden-file policy. Pages keeps its github-pages artifact and page_url
output. No workflow permissions/triggers or unsafe-fork escape hatches change.

The target integrity workflow still checks out only the trusted base SHA with
persist-credentials:false. Its new checkout cannot be exercised by its own PR's
trusted-base run; inspect the first subsequent PR gate after merge. Ordinary PR
CI exercises the new checkout and native installer artifact uploads. Manual
Passport and actual Pages upload/deployment remain unexecuted by this update;
local docs checks and metadata review do not establish deployment success.
