# Registry deployment

### Requirement: Credential-free verification
Forge SHALL build and test the locked hosted registry on pull requests and main without production credentials.
#### Scenario: Fork pull request
- **WHEN** a fork submits application changes
- **THEN** only credential-free checks execute and no production environment or deploy token is used.

### Requirement: Exact successful main authority
Forge SHALL deploy only a same-repository push to main after mandatory quality and registry checks pass, and check freshness before mutation.
#### Scenario: Stale or failed run
- **WHEN** checks fail or queued source no longer matches main
- **THEN** production deployment is refused without calling Cloudflare.

### Requirement: Serialized protected deployment
Forge SHALL bind production deployment to a main-only GitHub environment and serialize production updates without cancelling an admitted update.
#### Scenario: Concurrent main updates
- **WHEN** a newer main update arrives during deployment
- **THEN** it waits and must pass its own checks/freshness guard before a later deployment.

### Requirement: Preserve resources and secrets
Forge SHALL deploy existing Worker bindings with no provisioning, schema mutation or transfer of app OAuth/server secret values from GitHub.
#### Scenario: Missing deployment token or incompatible bindings
- **WHEN** authority or reviewed binding configuration is absent or mismatched
- **THEN** deployment fails closed and never resets storage or substitutes resources.

### Requirement: Honest operational result
Forge SHALL record deployed source/version and require bounded read-only live smoke checks before reporting a successful rollout.
#### Scenario: Failed rollout
- **WHEN** upload or readback fails
- **THEN** the job reports failure and retains diagnostic/version evidence without claiming an automatic rollback or successful deployment.
