# Installer transfer bounds

### Requirement: Finite size-aware native transfer

#### Scenario: Slow native asset download
**WHEN** a release archive and checksum are selected for installation
**THEN** the installer SHALL apply an absolute300seconds plus declared bytes at
32KiB/s, capped at3600seconds, while retaining independent byte/integrity bounds
and the separate300second metadata bound.

### Requirement: Explicit bounded operator override

#### Scenario: Invalid override
**WHEN** a supplied download-timeout override is not an integer from1through3600
**THEN** installation SHALL refuse before creating or changing the managed prefix.

### Requirement: Refusal does not activate partial bytes

#### Scenario: Transfer exceeds absolute bound
**WHEN** the selected deadline expires, even while bytes are progressing
**THEN** the installer SHALL kill and reap its gh child, remove private staging,
and retain the previous active installation without automatic retry. A later
explicit bounded attempt SHALL still verify the independently selected bytes.
