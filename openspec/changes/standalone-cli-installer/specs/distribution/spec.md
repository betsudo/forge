# Publishing client distribution

### Requirement: Small verified distribution
#### Scenario: Download or tamper
**WHEN** a user obtains the CLI through the fixed public installer
**THEN** downloads SHALL be bounded HTTPS and a pinned primary signature SHALL
bind the archive/source inventory before extraction or execution; tampering,
unsafe archive entries and mismatched versions/digests SHALL refuse activation.

### Requirement: Owned staged installation
#### Scenario: Fresh, repeated or conflicting install
**WHEN** verified payloads are installed or a command already exists
**THEN** installation SHALL use private staging and exclusive admission, preserve
foreign commands/config/data, activate only complete verified immutable files and
refuse unknown ownership rather than overwrite or delete unrelated resources.

### Requirement: Explicit prerequisites and human identity
#### Scenario: Missing tooling or credentials
**WHEN** Python/GPG prerequisites are missing or publication identity is not set
**THEN** the installer SHALL provide actionable setup and require explicit package
installation opt-in; it SHALL not create/import user private keys or credentials,
change native toolchains or silently modify shell profiles.

### Requirement: Source-bound release and usable command
#### Scenario: Successful release/install
**WHEN** the new immutable signed release is published after review and CI
**THEN** zkforge SHALL run the current stdlib client including file/env selection,
source provenance and help; actual private-prefix readback SHALL precede delivery
acceptance and historical beta assets SHALL remain untouched.
