# Governance boundaries

Use named repository rulesets with explicit branch targets and empty bypass
lists. Main/default and one-level release/* have separate review parameters;
the owner explicitly selected zero required approvals on 2026-12-14. Code owners are
@yshyn-iohk and @patextreme, both observed administrators, with no invented
team/expertise. File ownership routes review; enforcement is a separate rule.
A zero approval count must also disable code-owner and last-push approval
requirements to avoid a hidden distinct-actor dependency. Both main and release targets use zero required approvals with code-owner and
last-push approval disabled. Independent source review remains process evidence,
not an enforced automated review status. PR authors cannot approve themselves.

Required contexts are PR integrity gate and Forge quality gate, App15368,
strictly up to date. No optional real-proofs, path-filtered installer, Pages,
Passport or merge-group context is universally required. Permit merge commits
to preserve existing reviewed signatures; do not require incompatible linear
history or activate an unqualified queue. All review conversations resolve.
Block branch deletion/force-push, require signed commits, and grant no bypass.
The status-check creation exception waives checks on new protected refs; it
does not whitelist an accepted base or prove initial PR/DCO/issue/review acceptance.
Selecting an already accepted signed base is an operator protocol; signatures
remain a separate rule. Subsequent updates require the protected PR gates.
The single-level pattern does not protect nested or differently named branches.

The Actions event exception targets only .github/workflows/pr-integrity.yml
and only pull_request_target. It changes no actor/dependency/action-source/token
permissions. Existing default event protection remains for other workflows;
validate actual applicability and a real job rather than assuming policy
creation alone establishes availability. The verifier continues using exact
trusted-base source and read-only metadata, never PR code or credentials in
checkout. App binding identifies GitHub Actions, not a workflow trust boundary.

Read current state, preserve raw snapshots and exact payloads, independently
review, apply narrow settings, then read back exact IDs/parameters. Qualify an
actual signed issue-linked governance PR. Activate required checks only after
both run. Integrate only that reviewed PR if its chosen approval mode permits;
never bypass a required reviewer or direct-push main. CODEOWNERS uses the base
branch's file and does not become active merely by appearing on a feature PR.
Rollback uses only IDs created/changed by this task after checking no concurrent
changes; do not remove another operator's policy or weaken unrelated rules.
