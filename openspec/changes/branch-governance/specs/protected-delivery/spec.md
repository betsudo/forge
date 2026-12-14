# Protected repository delivery

### Requirement: Owned source and explicit review mode
Every current/future tracked path SHALL have verified real CODEOWNERS, including
the ownership file and policy definitions. The selected main approval count and
codeowner/last-push flags SHALL agree; no self-approval is claimed.

#### Scenario: New nested file
- **WHEN** a new nested file is introduced,
- **THEN** the catch-all assigns both verified administrators and later explicit
  patterns retain that owner set without an ownerless override.

### Requirement: Stable enforced gates
Protected targets SHALL require PRs, strict expected-App integrity/quality
statuses, signatures and resolved conversations, with no configured bypass,
deletion or non-fast-forward updates. Feature branches SHALL remain ordinary
working branches. The status-check creation exception SHALL be documented as
an exception rather than an accepted-base whitelist.

#### Scenario: Healthy governance PR
- **WHEN** the operator prepares to make the two statuses mandatory,
- **THEN** real current integrity and quality jobs SHALL have executed and their
  accepted scope SHALL distinguish PR head, ordinary merge-ref quality, skipped
  optional proofs and independent source review.

### Requirement: Narrow trigger exception
Only the existing trusted metadata workflow SHALL receive the
pull_request_target allow rule. Other workflows SHALL retain default event-policy
behavior and existing actor, token and action-source permissions.

#### Scenario: Startup availability
- **WHEN** an authorized governance PR event occurs after exact policy readback,
- **THEN** an actual integrity job and verdict SHALL establish availability;
  startup_failure SHALL NOT be treated as a successful policy check.

### Requirement: Auditable application
The operator SHALL retain snapshots, exact reviewed payloads, apply/readback
receipts, signed source review, actual checks, metrics and resource disposition.
The operator SHALL refuse raced identities rather than force-applying stale
settings.

#### Scenario: Concurrent configuration change
- **WHEN** current settings differ from the reviewed pre-application snapshot,
- **THEN** the operator SHALL stop the stale mutation and re-review the new state
  without replacing another operator's policy or weakening unrelated rules.
