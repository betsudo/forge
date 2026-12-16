# Native formats

### Requirement: Supported formats only
The native coordinator SHALL accept only the existing pinned JSON3.0 and JSON3.1 formats and delegate each to its matching worker. It SHALL refuse retired v2 imports, generation and reads before unsupported backend work, without deleting existing stored bytes.

#### Scenario: Retired input or stored record
- **WHEN** a caller supplies v2 bytes or requests a retired stored artifact
- **THEN** the request fails, no v2 generation/source publication occurs, and preservation controls retain existing bytes.

### Requirement: Exact independent identities
The coordinator SHALL preserve each worker's exact source, dependency, serialization, verified parameter and build identities. Cache hits SHALL verify bytes and preserve actual verifier identities through eviction/regeneration; wrong profiles, pins, descriptors or corruption SHALL fail closed.

#### Scenario: Warm result or substituted identity
- **WHEN** a supported result is reused, regenerated after eviction, or presented with a mismatched identity/member
- **THEN** actual bytes and qualified premises are checked, valid verifier identity remains stable, and substitutions refuse without fallback.

### Requirement: Controlled generation and recovery
The native service SHALL retain single-producer cache admission and joined concurrent requests. Proofs, verifications and negative assertions SHALL execute rather than using cached test outcomes. Interrupted owner recovery SHALL establish owned inactivity before further private work.

#### Scenario: Joined generation and interrupted owner
- **WHEN** processes request the same missing recipe or a controlled test terminates its producer
- **THEN** one backend producer is admitted, recovery preserves identity after owner settlement, and executed proof/refusal assertions determine success.

### Requirement: Complete public integration
The public native package/helpers/help and optional proof workflow SHALL describe the two supported graphs and preserve the existing mandatory quality, integrity, public Action/client and packaging checks. The removed v2 executable tests SHALL be replaced by meaningful supported-format proof and refusal controls.

#### Scenario: Native and hosted publishing checks
- **WHEN** the public source is built and its default checks run
- **THEN** both workers and the coordinator compile, supported/refusal tests execute, and all prior customer publishing gates remain required without v2 fallback.

### Requirement: Scoped evidence and preservation
Qualification SHALL bind exact source/binary/input identities and distinguish fresh macOS crypto, Linux source checks, old component evidence and unperformed release/platform work. Native source retirement SHALL preserve production resources, credentials, historical evidence and unrelated/shared data.

#### Scenario: Source delivery with deferred binary release
- **WHEN** a reviewed source candidate passes its admitted local/remote gates
- **THEN** the delivery reports only observed counts/platforms, records deferred portable release work and cleans only owned inactive rebuildable output.
