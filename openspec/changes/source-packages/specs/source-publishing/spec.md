# Source publishing
### Requirement: Optional signed source attachment
Forge SHALL preserve original compiler bytes and v1 publishing while binding optional source payloads through a separate signed manifest and v2 inventory.
#### Scenario: Source tampering
- **WHEN** a declared source or manifest differs from its signed hash
- **THEN** publication is rejected without a committed provider alias.
### Requirement: Bounded explicit import resolution
The CLI SHALL resolve only within explicit roots with bounded nonsymlink reads and report unresolved or ambiguous dependencies without a reproducibility claim.
#### Scenario: Sibling import and escape
- **WHEN** a relative parent import stays inside an approved root it is included
- **THEN** an escaping import is recorded unresolved and no outside bytes are read.
### Requirement: Safe related package reference
Forge SHALL accept only a validated optional npmjs or GitHub Packages HTTPS reference as signed publisher metadata.
#### Scenario: Credential URL
- **WHEN** a package URL contains credentials or an unsupported host
- **THEN** the CLI and service reject it.
### Requirement: Publisher authorization and browser forms
Forge SHALL restrict sessions and CLI keys to configured numeric publishers and preserve same-origin CSRF checks with friendly browser guidance.
#### Scenario: Expired form or denied account
- **WHEN** a form token is stale or a GitHub account is not allowlisted
- **THEN** the response explains recovery without automatic mutation replay or cross-account disclosure.
### Requirement: Readable themes
Forge SHALL support system/light/dark themes with readable typography and an independent Midnight developer-tool reference.
#### Scenario: Theme choice
- **WHEN** a visitor selects a theme
- **THEN** only the appearance preference persists and protected credentials are never stored by the theme code.
