# Hosted registry account admission

The hosted registry is a quiet preview open to the first 30 total GitHub accounts. Existing `accounts` rows count toward that total and remain durable; signing out or revoking a key does not free a place. Existing members can sign in when the preview is full.

GitHub's positive safe-integer numeric account ID is the membership identity. Login names are labels only, and provider-supplied roles grant nothing. A single D1 batch conditionally admits or updates the account, rotates that account's session and inserts the replacement session from the admitted account row. Returned account IDs are checked before a cookie is issued. A database failure reports sign-in unavailable; capacity reports `preview_full` with `Retry-After: 3600`. Neither path deletes accounts, credentials or artifacts.

Session and bearer authorization join durable account membership while retaining expiry, revocation, scope, hash, CSRF and ambiguous-credential checks. `OWNER_GITHUB_ID` remains separate authority for the owner-only legacy artifact-set write route. Contract publication continues to require the existing registered-GPG verification and account isolation.

A response can be lost after D1 commits. Forge does not compensate by deleting the account; a deliberate later sign-in recovers the durable membership. Deployment and production credential changes remain separate gates from this source contract.
