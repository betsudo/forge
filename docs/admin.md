# Administration

Sign in with the configured administrator's GitHub account and open `/admin`
directly or use your bookmark. Administration is intentionally absent from navigation. Choose **Return to publications** to
use Forge normally. The initial administrator is `yshyn-iohk`, identified by
GitHub's stable numeric ID `102033808`; a login rename does not transfer access.

This first area is read-only. It reports preview membership, logical retained
artifact bytes, published contracts, retained drafts, legacy sets and active CLI
key counts, with bounded account and recent-publication summaries. Snapshots are
observed on demand; use Refresh for a new observation. Actual zero is shown only
after successful queries. Uncertain accounting or unavailable storage is an error,
not a fabricated healthy zero.

Logical bytes use the same inventory accounting as user quotas. They include
drafts and retained snapshot revisions and exclude metadata overhead and
unreferenced objects. They are not physical R2 storage, network transfer, pricing
or a spending ceiling. Legacy sets and contract publications have separate counts.
The page exposes no raw metadata, signatures, receipts or credential hashes.

`ADMIN_GITHUB_ID` is dedicated nonsecret deployment configuration. Missing or
malformed configuration disables admin access without affecting ordinary Forge
pages. It does not fall back to a username, first member or `OWNER_GITHUB_ID`;
the latter retains its existing legacy publication authority. Publication
ownership, the15-account preview,50GB account allowance and disabled billing stay
unchanged. An administrator's ordinary requests follow the normal account rules.

Every admin page and `GET /v1/admin/overview` requires a current browser session
and the configured numeric identity. CLI bearer tokens, mixed cookie/bearer
requests and client-supplied role headers grant no access. Logout, expiry or
rotation before final SQL-time disclosure admission refuses the observation;
already disclosed information cannot be retroactively recalled. Keeping the URL unlisted does not grant access or replace the authorization boundary. Browser-back restoration clears
the private snapshot and revalidates access.

There are no admin write, impersonation, account-deletion, quota-override, payment
or cross-account key-management controls in this slice. Those require separate
contracts and review. Roll out through protected main and the existing exact-main
production deployment guard; do not enter additional runtime secrets or migrate
the database for this feature.
