# Customer publishing Action

### Requirement: Complete attributed bytes
The Action and client SHALL preserve complete original compiler manifests and artifact/source inventories and accept only supported ZKIR3.0/3.1 publications. The Action SHALL accept an existing registered signer or exact raw pre-signed Forge metadata/signature, with account and file identity validation; it SHALL never compile, prove or generate keys.

#### Scenario: Switched input or signer
- **WHEN** an input member, raw signed metadata, compiler manifest or authenticated publisher differs from the declared identity
- **THEN** publication fails without normalizing signed bytes, granting authority or emitting success outputs.

### Requirement: Bounded account-only execution
The Action SHALL use an explicit protected credential-file reference, supported trusted workflow context and finite total/network/body limits. It SHALL treat inputs as nonexecuted data, exclude credentials/child diagnostics from observable output, and avoid automatic mutation replay after an uncertain result.

#### Scenario: Untrusted context or uncertain response
- **WHEN** a fork/PR context, injected input, redirected request, reflected credential or lost mutation response is observed
- **THEN** no success output or automatic publishing retry occurs, and credentials remain absent from logs, packages and outputs.

### Requirement: Honest committed outputs
Success SHALL emit only committed receipt-derived publication ID, original manifest hash and validated immutable provider URL after public raw readback. Pre-signed mode SHALL require exact detached-signature readback; mutable snapshot aliases SHALL remain distinct. Attribution SHALL NOT be described as proof correctness or verified workflow/build execution.

#### Scenario: Snapshot or switched receipt
- **WHEN** a snapshot commits or a server returns a mismatched identity/hash/origin/signature
- **THEN** success uses the immutable revision URL with a separate moving alias, while mismatches fail before success outputs.

### Requirement: Explicit optional public provenance
Signing-mode repository/revision SHALL be explicit optional claims, without workflow defaults. Revision SHALL require repository; repository-only may retain null revision. Pre-signed mode SHALL reject claim overrides and preserve exact bytes.

#### Scenario: Private-looking repository context
- **WHEN** the caller omits provenance, supplies repository only or both fields, or supplies revision without repository
- **THEN** omission discloses no repository/ref claim, explicit values are preserved, revision-only fails before publication, and trusted workflow admission still applies.

### Requirement: Reproducible isolated distribution
The composite Action SHALL run on supported POSIX Python environments from its own pinned checkout. Its deterministic allowlisted archive SHALL contain the four transitive Python runtime modules, action metadata and unchanged license, without credentials/config/logs or runtime dependencies on a developer checkout. Required CI gates SHALL execute the focused tests without dropping their existing checks.

#### Scenario: Extracted package and public revision
- **WHEN** the same source is packaged twice and extracted into an unrelated directory, then exposed as a reviewed public revision
- **THEN** archive bytes match, actual helper behavior imports/runs independently, and examples pin an actually published full revision with truthful CI/integration limits.
