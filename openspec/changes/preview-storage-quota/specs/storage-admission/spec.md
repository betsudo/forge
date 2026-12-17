# Preview storage admission

### Requirement: Bounded membership
The service SHALL admit at most15 total durable GitHub accounts, preserving returning-member authority and all existing authentication controls.
#### Scenario: Last account slot
**WHEN** two verified identities race with14 existing accounts
**THEN** exactly one SHALL be admitted and existing members SHALL still sign in when full.

### Requirement: Atomic retained artifact reservations
The service SHALL reserve at most3,000,000,000 logical artifact bytes per account before any new contract or legacy artifact R2 write, with account and immutable pin binding.
#### Scenario: Concurrent last capacity and retry
**WHEN** distinct signed publications race for the final capacity or an identical publication is retried
**THEN** only fitting new reservations SHALL succeed, the identical retry SHALL charge once, and excess SHALL return storage_quota_exceeded with used, available, requested and limit bytes before storage side effects.

### Requirement: Historical continuity and fail-closed accounting
The service SHALL include drafts, all retained snapshot revisions and historical legacy sets without losing usage during migration; malformed accounting SHALL fail closed. Authenticated exact historical adoption SHALL add no charge even for existing overquota accounts.
#### Scenario: Migration, interrupted upload and historical records
**WHEN** the additive migration is repeated, an upload fails after admission or an old-version row arrives after migration
**THEN** reservations and validated historical bytes SHALL remain counted, corrupted accounting SHALL return503, and existing public artifacts SHALL remain readable without automatic deletion.

### Requirement: Credential and storage authority
The service SHALL recheck live credentials before reservation replay and retain tenant, signature and publication visibility boundaries.
#### Scenario: Revoked or foreign credential
**WHEN** a revoked credential replays an admitted publication or a foreign account requests its accounting or uploads
**THEN** it SHALL receive no new publication authority, and no secret or foreign usage SHALL be disclosed.

### Requirement: Default-off billing boundary
The service SHALL expose no working checkout or paid entitlement while BILLING_ENABLED is false and SHALL fail closed if enabled without a qualified provider.
#### Scenario: Disabled preview billing
**WHEN** a signed-in account requests billing capability or checkout during preview
**THEN** capability SHALL report disabled, checkout SHALL be refused and no payment-provider request or entitlement mutation SHALL occur.
