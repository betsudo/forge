# Read-only administration

### Requirement: Explicit current admin session

#### Scenario: Dedicated numeric identity
**WHEN** an admin HTML or API route is requested
**THEN** the service SHALL require a current stored browser session matching the
canonical explicit admin ID and SHALL reject any Authorization header, ordinary
user, stale session, forged role or username-based privilege.

#### Scenario: Configuration failure
**WHEN** admin configuration is missing or malformed
**THEN** admin access SHALL be unavailable without granting fallback authority or
breaking ordinary account and publishing routes.

### Requirement: Bounded coherent operational observations

#### Scenario: Successful snapshot
**WHEN** an authorized administrator requests an overview
**THEN** the service SHALL read a coherent SELECT-only snapshot with an actual
table read before its observed timestamp, validate safe integer counts and
accounting, and disclose at most20 safe rows per summary list.

#### Scenario: Lost authority or uncertain accounting
**WHEN** the session becomes invalid before final SQL-time disclosure admission,
or accounting/query results are invalid or unavailable
**THEN** the response SHALL refuse disclosure or report unavailable, respectively,
without partial private data, fabricated zero values or database mutations.

### Requirement: Calm isolated presentation

#### Scenario: Switch between account and administration
**WHEN** the configured administrator uses ordinary Forge pages
**THEN** publishing and quota behavior SHALL remain ordinary and an explicit Admin
switch SHALL lead to a separately labeled read-only area with a return link,
escaped text, no-store responses and accessible390px mobile layout.

### Requirement: Preserve existing authorities and artifacts

#### Scenario: Read-only delivery
**WHEN** administration is deployed
**THEN** publication ownership, user data, credentials, public SDK bytes,
15-account/3GB admission, billingOFF and qualified backend/serialization pins
SHALL remain unchanged; no destructive, impersonation or administrative write
capability SHALL be introduced.
