# Delivering a Forge change

1. Resolve the issue, current destination and applicable repository instructions.
   Define the smallest useful behavior and preserve qualified crypto pins.
2. Add an OpenSpec proposal, design, requirements/scenarios and tasks before a
   behavioral implementation. Keep ADRs proposed until owner acceptance.
3. Use an isolated `codex/` worktree and one source writer. Register exclusive
   targets/worktrees with the iteration-disk-cleanup skill; check disk before
   large batches. Do not delete another task's data or turn cache hits into tests.
4. Implement the behavior and meaningful refusal/failure controls. Use Nix via
   `./bootstrap.sh`, run cheap prerequisites first, then appropriate functional
   checks. Record original failures and actual executed scope/platform.
5. Freeze the source for independent review. Authentication, artifact identity,
   concurrency and release readiness require independent boundary review. Bind
   findings and checks to the exact head/base; resolve real findings before merge.
6. Commit with configured GPG identity, Conventional subject, matching DCO,
   standalone `Refs #N` and `Assisted-by: AI`. Open a draft PR with validation and
   limitations. Bot proposals have the same commit-integrity requirements.
7. Observe current-base required CI and any relevant path-specific qualification.
   Diagnose failures before retrying. A bounded same-head retry may investigate a
   plausible transient; it does not prove a root cause or waive a red gate.
8. Merge only with authorization through normal protected-main rules, without
   bypass. Verify the resulting commit and existing automatic production job.
   Verify the exact live deployment and affected behavior before claiming rollout.
9. Close the issue/tasks honestly, retain receipts/history and remove inactive
   owned rebuildable resources. Explicitly defer active/shared/dirty resources.

No private evidence path is a product dependency. Never put tokens, credentials,
private signing material or private contract sources into public review reports.
No background supervisor, paid service, release or credential mutation follows
automatically from these instructions; session authorization still governs them.
