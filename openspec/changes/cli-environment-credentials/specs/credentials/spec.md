# CLI credential references

### Requirement: Explicit exclusive source
#### Scenario: Configure a credential reference
**WHEN** a user configures a server
**THEN** the CLI SHALL require exactly one file or environment reference, retain
schema1 file compatibility and write only a protected schema2 variable name for
environment mode, never its value or an automatic override.

### Requirement: Fail-closed runtime resolution
#### Scenario: Missing, malformed or ambiguous credentials
**WHEN** configuration is ambiguous, its types/fields are invalid, or the selected
environment value is missing, oversized, non-ASCII or not a valid Forge key
**THEN** the command SHALL fail before network/config mutation without exposing
the value or falling back to another credential/account.

### Requirement: Bounded secret custody
#### Scenario: Requests, diagnostics and signing children
**WHEN** an authenticated command resolves an environment credential
**THEN** only the existing bearer request authority SHALL use the value, current
redaction SHALL cover output/error paths, and Git/GPG children SHALL omit the
selected variable and FORGE_API_KEY without changing the parent environment.

### Requirement: Preserve existing service behavior
#### Scenario: File profile or existing publishing operation
**WHEN** an existing file profile or publisher uses the updated CLI
**THEN** protected file checks, account/signature/artifact verification, deadlines,
revocation/scopes, schemas on the server and qualified pins SHALL remain unchanged.
