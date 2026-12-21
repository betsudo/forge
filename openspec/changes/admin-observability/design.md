# Session-only operational observation

One existing Worker serves `GET /admin` and `GET /v1/admin/overview`. A dedicated
canonical positive `ADMIN_GITHUB_ID` is compared with the current stored browser
session account ID. Any Authorization header is refused on these routes, even
with a valid admin cookie. No client role, handle, first-user or legacy-owner
fallback grants authority. Missing/malformed admin configuration disables admin
only; ordinary account routes retain their behavior.

Read all operational data in one bounded SELECT-only D1 batch. Pin the snapshot
with an actual accounts read before observing `as_of`. Return account capacity,
logical retained inventory bytes, contract published/draft counts, legacy set
counts and active key counts. Account/publication summaries expose only selected
safe identifiers, labels, states, sizes and times, at most20 rows per list with an
honest truncation indicator. Never expose key/session hashes, raw metadata,
signatures, receipts, source contents, object keys or service credentials. Recheck
the current session at SQL time before disclosing results. Malformed accounting,
incoherent query results or database failure returns unavailable, never fabricated
zero success. Label logical inventory separately from physical storage and cost.

Reuse the current server-rendered shell, safe HTML escaping, self-only CSP and
light/dark themes. The ordinary navigation gets a server-authorized Admin link;
admin has a clear return to publications. The link is a hint, not authorization.
Use friendly HTML401/403/503 and machine-readable API errors, no-store responses,
keyboard-accessible tables and local table scrolling at390px. No polling, external
assets, new dependency, migration, production test fixture or admin write route.

Tests use the actual Worker and isolated Miniflare D1 with synthetic accounts.
Source review, actual CI, live deployment and real browser checks are distinct
gates. Existing app credentials remain in Cloudflare; the admin ID is nonsecret
reviewed configuration checked by the deployment guard.
