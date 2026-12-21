# Hosted registry deployment

The production service is [zkir.download](https://zkir.download). Once the owner installs the deployment token and the reviewed workflow is merged, changes to this
hosted slice deploy automatically from `main` after the existing quality gate
and the hosted-registry checks pass. Customer artifact publishing from GitHub CI
is a separate feature tracked in [issue84](https://github.com/betsudo/forge/issues/84).

## Pipeline

1. Pull requests and main pushes build the pinned Cloudflare package and execute
   protocol/UI, source/publication/client and deployment-guard checks without a
   production token. The required **Forge quality gate** also requires these
   registry checks; the existing native checks remain intact.
2. A production job is eligible only for a same-repository push to `main` after
   that gate succeeds. It checks out that exact commit, rebuilds/tests without
   credentials, validates the built account/domain/bindings and checks current
   remote main before mutation. A newer main commit refuses the queued update.
3. The final deploy step alone receives `CLOUDFLARE_API_TOKEN`. It uses pinned
   `cf1.1.0`, `--prebuilt --no-provision`, no `--force` and no secrets file. The
   existing app secrets are explicitly declared by name and inherited by the
   pinned deployment library; their values stay in Cloudflare.
4. Read-only live checks verify the landing/guide and their stylesheet/animation script, anonymous private-route denial
   and the original DID compiler-manifest hash. The Actions summary records the
   source and returned Worker version. This is not a real OAuth login, customer
   publishing, fresh SDK all-circuit or proof-generation qualification.

Production jobs serialize without cancelling an admitted update. Main workflow
runs also avoid cancellation; only superseded PR runs cancel. This serializes
this pipeline, not unrelated manual operators. Keep manual deployments quiet
while CI is deploying. A main update racing after the freshness check may be
followed by a newer successful deployment; there is no cross-system atomic lock.

## Production environment

Create a GitHub environment named **production**, with deployment branches set
explicitly to **main only**, no required reviewer (owner selected automatic
main deployments), and administrator protection bypass disabled as the desired policy. The Dec17 environment readback still reports administrator bypass enabled; disabling it remains an owner UI action, and this source does not claim it changed. Preserve all
existing branch rules and mandatory check names.

Environment variable:

- `CLOUDFLARE_ACCOUNT_ID`: `3244a89b22728bb80d312fc329a4b278` (public identifier).

Environment secret:

- `CLOUDFLARE_API_TOKEN`: dedicated account-owned token for this pipeline.

The unchanged pinned `cf1.1.0` command reconciles the configured Custom Domain
on every deployment. Cloudflare's per-Worker Editor role does not currently
cover Custom Domains, so a token scoped to only `forge-registry` is insufficient
for this command. The statically reviewed candidate is **Workers product Editor**
for only account `3244a89b22728bb80d312fc329a4b278`, plus **Workers Routes Write/Edit**
for only the `zkir.download` zone. This candidate has not been tested with a live
token; the owner must explicitly accept its authority over other Workers in that
account before creating a dedicated finite-expiry token.

Do not add Admin, API-token management, DNS editing, direct D1/R2 roles, all
accounts/zones or broad platform templates. No unconditional Zone Read need was
established. Product Editor is broader than one Worker and can alter Worker code,
settings and secrets; deployed code can use existing data bindings. The absence
of direct database/storage roles does not isolate those data from deployed code.
A one-Worker token requires a separately reviewed version-only deployment path
that avoids domain reconciliation; this pipeline does not implement that path.

The owner creates/enters this credential directly in Cloudflare/GitHub, never in
chat, a tracked file or build output. No app GitHub OAuth client/server secret is
copied to GitHub. Missing authority fails closed; do not broaden permissions
silently to make a run green. See current [granular permission guidance](https://developers.cloudflare.com/workers/authorization/)
and [cf CI authentication](https://developers.cloudflare.com/cf/ci/).

## Toolchain and test scope

Run development commands through `./bootstrap.sh`. The registry adds a separate
locked `integration/cloudflare/toolchain` Nix shell because cf's declared engine
range excludes the older root Node pin. It supplies supported Node24.22.3; root
Rust/native worker, serialization and parameter pins remain unchanged.

Install/build with:

```sh
./bootstrap.sh -- nix develop --no-update-lock-file ./integration/cloudflare/toolchain -c bash -c '
  set -euo pipefail
  cd integration/cloudflare
  npm ci --ignore-scripts --no-audit --no-fund
  node_modules/.bin/cf build
  node_modules/.bin/cf deploy --prebuilt --dry-run --no-provision
'
```

The fast suite explicitly excludes two **external qualified-artifact** campaigns:
`publish both existing qualified v3 exports...` requires real export fixtures;
`original DID compiler bundle...` requires the full independently verified DID
bundle and SDK dependencies. It executes all other current protocol/UI tests,
including signature, alias race, live-key, malformed inventory and source tests.
It must not claim those two expensive campaigns ran in CI. Their real existing
qualification evidence is separate from cached dependencies or fast test results.

## Failure and recovery

There is no automatic database migration, reset, prototype deletion, resource
provisioning or artifact regeneration in deployment. Existing production accounts, credentials, artifacts and named bindings must remain unchanged.
The Worker uses durable `accounts` membership for the first 15 total GitHub accounts;
the retired publisher-allowlist binding must not be restored.

A failed deploy command can have an uncertain remote outcome; a failed smoke
check can follow an already-live version. Inspect the Actions log/summary and
Cloudflare deployment/version history before retrying. Do not equate a failed
job with a rollback. A rollback must select a known compatible prior Worker
version explicitly, verify bindings/schema compatibility and run the same
read-only smoke checks. Rolling code back does not roll database or R2 data back.

A source PR or configured environment is not proof of a successful CI deployment.
Record actual main/run/version and live readback after the production credential
is installed and the first rollout has completed.

## Historical pre-token source preparation — 2026-12-17

The following three paragraphs describe the earlier source-only checkpoint, not current configuration. The owner has since saved the production token; the current upgrade is15 accounts plus the additive quota schema below. Actual rollout results belong in the deployment record.

Historical synchronization copied Worker/UI/landing from source5231aee14b250be860870b8f4d2d6d0c1fe2894e (Worker6967ef26). Those identities and the initial e62cfd1 green checks are historical component evidence, not the current preview or an automated rollout.

The observed previous live component is runtime05e2c2c / Workerd04bb8cf-7d9d-479c-b750-e2cdb1d366c9. Public main8c8 and draft PR91 remain distinct from reviewed preview functional source5c5f5a132eae9f845bcaf365af0a70df3e8883e5 and this containing documentation commit. The preview replaces only the obsolete publisher allowlist with durable first30-account admission; no schema migration, data deletion or new resource binding is introduced.

The production environment is configured main-only with no required reviewer, and its account variable is correct. Its observed secrets list is empty and administrator bypass remains enabled. Disabling bypass is the desired configuration, not an observed completion. The dedicated deployment token remains a manual owner gate; existing CLI authentication lacks the account API-token creation grant. No credential is copied into source. Source reviews or passing preparatory checks do not prove a successful main CI production deployment. Record the actual merged source, healthy required checks, rollout/version and live readback after the token is entered.


## Storage-quota upgrade

Before deploying the quota-capable Worker for the first time, an authorized operator applies `integration/cloudflare/quota-schema.sql` to the existing D1 database and verifies its table/view. This additive schema creates no replacement resources and deletes no records. CI does not silently apply arbitrary migrations. Reapplying this exact schema is idempotent.

The effective usage view includes reservations plus validated historical contract inventories and legacy four-member receipts without reservations, including rows inserted by an older Worker after migration. New signed drafts and legacy sets reserve capacity before R2 writes. Reservation and new draft creation commit in one transaction. Retry/adoption of an exact already-counted identity adds no bytes. Invalid accounting fails closed with503; quota exhaustion returns413 `storage_quota_exceeded` with used, available, requested and limit bytes. `GET /v1/storage` is authenticated and account-scoped.

The current account quota is50,000,000,000 logical artifact bytes, including incomplete drafts and all retained snapshot revisions. Descriptor/signature/database metadata and historical unattributable R2 orphan overhead are excluded; it is not a physical-bucket or request-spending ceiling. No failure, logout, key revocation or snapshot advance automatically refunds space. Existing overquota users retain read/sign-in access. New identities are refused. Large publications use8MiB authenticated parts,512MiB/file,32GiB/bundle and1,024files, with2MiB compiler JSON and128KiB signed metadata bounds.


### Large-publication schema transition (#123)

Before deploying the multipart-capable Worker, apply the reviewed migration
`integration/cloudflare/migrations/0001_large_publications.sql` using the existing
operator Cloudflare profile and the exact configured database ID. For this cf
project, run from `integration/cloudflare` in its pinned toolchain:

```sh
cf d1 migrations list 516b79cc-0891-457b-8a52-ea1bb200034c --dir ./migrations
cf d1 migrations apply 516b79cc-0891-457b-8a52-ea1bb200034c --dir ./migrations
```

These cf migration commands target the remote database by default. Capture the
existing schema/table counts and recovery bookmark first, then verify the two
new upload tables and updated view; preserve all existing data. Migration files
are transactional and recorded by the provider. CI still does not silently apply
arbitrary database migrations. The old quota-schema.sql is historical setup;
reapplying CREATE VIEW IF NOT EXISTS alone cannot update its256/32MiB assumptions.

The default allowance is50GB for every account; there is no owner-ID override.
Logical reservations include retained drafts and snapshots. Multipart staging has
an additional four-active-session bound per account (at most512MiB each), plus a
4,096-session history bound. Ready staging cleanup debt still counts against
active admission. An uncertain empty R2 create can leave an empty provider MPU;
its recorded unique prefix is for explicit operator/lifecycle reconciliation.
No failure or abort deletes final objects or refunds logical reservations.
