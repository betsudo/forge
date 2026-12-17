# Account admission

### Requirement: Durable bounded membership
The service SHALL admit at most30 total distinct accounts through concurrent GitHub callbacks, counting existing accounts, and SHALL allow existing members to return when full.

#### Scenario: Last slot and returning member
**WHEN** two distinct verified GitHub identities race with29 admitted accounts
**THEN** exactly one new account and its session SHALL commit, the other SHALL receive503 preview_full with Retry-After3600 and no session cookie, and an existing member SHALL still sign in without adding a slot.

### Requirement: Atomic session admission
The service SHALL commit conditional admission and account-scoped session rotation in one D1 batch, verify returned account identities before issuing a cookie and preserve accounts and credentials without slot reclamation.

#### Scenario: Session failure and duplicate callbacks
**WHEN** session insertion fails after proposed admission
**THEN** account and session mutations SHALL roll back and return503 signin_unavailable; concurrent valid callbacks for the same identity SHALL consume one membership with last committed session authority.

### Requirement: Stable identity and existing credential boundaries
The service SHALL accept only a trusted positive safe-integer numeric GitHub ID and SHALL authorize cookie and bearer credentials through admitted membership while preserving all lifetime, scope, CSRF, ambiguity, signature and tenant boundaries. Only the explicitly configured owner ID SHALL retain the existing legacy write role.

#### Scenario: Newly admitted and forged identities
**WHEN** a new member authenticates without the obsolete allowlist or a foreign credential or role is forged
**THEN** the new member SHALL access only its own existing contract scope, foreign or orphan credentials and invalid provider identities SHALL fail, and another member SHALL not gain the owner legacy write role.

### Requirement: Honest preview onboarding
The service SHALL explain open first30-total-account GitHub registration and full-capacity recovery quietly, without requiring an invitation, fabricating remaining slots or automatically retrying OAuth callbacks.

#### Scenario: Capacity and provider barriers
**WHEN** the preview is full or OAuth browser binding, state, PKCE or CSRF is invalid
**THEN** UI and JSON SHALL preserve the correct refusal status, expose no secrets or successful signin cookie, and offer only safe deliberate recovery; public immutable reads SHALL retain their existing contract.
