# Protected repository delivery

## Requirement: Owned source and explicit review mode
Every current/future tracked path has verified real CODEOWNERS, including the
ownership file and policy definitions. The selected main approval count and
codeowner/last-push flags agree; no self-approval is claimed.

### Scenario: New nested file
The catch-all assigns both verified administrators. Last matching explicit
patterns retain the same owner set, without an ownerless override.

## Requirement: Stable enforced gates
Protected targets require PRs, strict expected-App integrity/quality statuses,
signatures and resolved conversations, with no configured bypass, deletion or
non-fast-forward updates. Feature branches remain ordinary working branches.

### Scenario: Healthy governance PR
Real current integrity and quality jobs execute before their contexts become
mandatory. Accepted check scope distinguishes PR head from ordinary merge-ref
quality, skipped optional proofs and independent source review.

## Requirement: Narrow trigger exception
Only the existing trusted metadata workflow receives a pull_request_target
allow rule. Other workflows retain the default event-policy behavior and
existing actors/token/action-source permissions.

### Scenario: Startup availability
After exact policy readback, an authorized PR event produces an actual
integrity job and policy verdict; startup_failure is never a successful check.

## Requirement: Auditable application
Snapshots, exact reviewed payloads, apply/readback receipts, signed source
review, actual checks, metrics and resource disposition are retained. The
operator refuses raced identities rather than force-applying stale settings.
