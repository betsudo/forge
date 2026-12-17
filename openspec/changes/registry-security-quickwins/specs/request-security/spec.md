# Registry request security

### Requirement: Conservative browser policy
Forge SHALL apply hostname-only30day HSTS, no-referrer, same-origin opener isolation and disabled camera/microphone/geolocation/payment/USB capabilities to application responses while retaining existing CSP and no-store handling.
#### Scenario: HTML, redirect and error responses
- **WHEN** a request produces a successful page, OAuth redirect or rejected request
- **THEN** the browser policy headers are present without subdomain/preload commitments and response status/body semantics are preserved.

### Requirement: Preserve public artifact consumption
Forge SHALL preserve public provider CORS/CORP, immutable versus mutable caching, integrity headers and GET/HEAD/OPTIONS behavior.
#### Scenario: Cross-origin SDK requests
- **WHEN** an app retrieves an existing provider artifact or preflights a public route
- **THEN** public cross-origin policy remains allowed and artifact bytes are unchanged; private/site responses default to same-origin CORP only when no explicit policy exists.

### Requirement: Unambiguous bounded credentials
Forge SHALL reject empty Authorization fallback and duplicate/empty/over128-character Forge auth cookies without database authentication lookup, retaining mixed-cookie/bearer denial and valid credentials.
#### Scenario: Malformed browser or bearer authority
- **WHEN** ambiguous cookie occurrences, oversized values or an empty Authorization header accompany a valid session cookie
- **THEN** no authenticated principal is selected, no protected operation occurs, and unrelated public reads retain their public response policy.

### Requirement: Bounded OAuth callback admission
Forge SHALL reject duplicate/empty/over128-character state or supplied duplicate/empty/over2048-character code before state lookup/provider calls and retain single-use bound denial handling.
#### Scenario: Callback validation and denial replay
- **WHEN** callback parameters exceed bounds or a valid bound provider denial is received
- **THEN** malformed input performs no database/provider work, while a valid bound denial consumes state once and its replay is refused.
