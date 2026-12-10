# Verified artifact distribution

### Requirement: Complete immutable publication
#### Scenario: Publish and repeat a compiler release
**WHEN** the authorized publisher supplies a complete compiler bundle and a trusted raw manifest SHA-256
**THEN** Forge SHALL verify original bytes, inventory, supported metadata and exact profile before exposing an immutable view. Identical retries SHALL verify the existing view; conflicting bytes SHALL fail without replacement.
#### Scenario: Interrupted or corrupt publication
**WHEN** publication is interrupted or bytes do not match the manifest
**THEN** Forge SHALL NOT expose a ready-looking partial release. Retry SHALL either publish a complete verified set or return an explicit failure.

### Requirement: Real provider consumption
#### Scenario: Fresh local consumer
**WHEN** a consumer retrieves the committed view through the qualified Node or Fetch provider
**THEN** it SHALL use the expected manifest hash and default integrity checks, obtain exact compiler artifacts, and execute genuine proof, verification and negative controls. GET, HEAD and range requests SHALL NOT generate keys.
#### Scenario: Unauthorized or corrupt read
**WHEN** a read has no valid credentials, an undeclared path or corrupt requested bytes
**THEN** it SHALL refuse within the documented local provider contract. A repaired original view SHALL permit a successful retry. Unrelated-file corruption SHALL be interpreted according to provider-read-recovery, not an invented whole-tree-per-GET guarantee.

### Requirement: Hosted visibility and access
#### Scenario: Staged cloud data
**WHEN** verified objects are uploaded but no immutable descriptor has been committed
**THEN** the hosted view API SHALL NOT expose them. Publication SHALL commit conditionally, authenticate publisher/reader roles separately, and stream rather than buffer large files.

### Requirement: Explicit asynchronous build
#### Scenario: Build request and stale worker
**WHEN** a build is admitted under its full source/profile/parameter recipe
**THEN** it SHALL have bounded resources and an idempotent job identity. A stale lease SHALL NOT finalize a newer attempt. Success SHALL return an artifact-set identity, not silently publish a compiler release or regenerate from a download.

### Requirement: Truthful staged evidence
#### Scenario: Local-only result
**WHEN** only local compiler and provider tests have passed
**THEN** evidence SHALL name exact tools, manifest/profile and host, commands, results, errors and limits. It SHALL NOT claim Cloudflare, TLS/browser, full Passport or arbitrary-contract qualification.
