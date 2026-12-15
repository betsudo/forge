# Cloudflare registry MVP

The Worker/D1/private-R2 service now supports complete signed contract publications
for FetchZkConfigProvider, alongside the retained private per-circuit API. See
[Contract publications](contract-publications.md) for current onboarding, metadata,
public provider URLs and mutable owner-managed snapshots. Only the configured
numeric GitHub owner can sign in; generation stays local. The account UI has
Publications, API keys and Quickstart views. Browser sessions cannot publish.

## Retained private per-circuit registry

Generate with the existing installed native CLI (auto-detects JSON 3.0 or 3.1):

```sh
zkir-forge prepare /absolute/circuit.zkir --output /new/export
```

Sign in at `https://zkir.download`, create a CLI key, and save it outside the
repository in a nonsymlink file with mode 0600. Configure a separate cloud config
so the existing local-service config remains intact:

```sh
python3 zkforge.py --config ~/.config/forge-cloudflare/account.json configure \
  --server https://zkir.download --api-key-file /absolute/private/forge.key
python3 zkforge.py --config ~/.config/forge-cloudflare/account.json publish \
  --from-export /new/export
python3 zkforge.py --config ~/.config/forge-cloudflare/account.json catalog
python3 zkforge.py --config ~/.config/forge-cloudflare/account.json metadata ARTIFACT_SET_ID
python3 zkforge.py --config ~/.config/forge-cloudflare/account.json download \
  ARTIFACT_SET_ID prover --output circuit.prover
```

Python uses the standard library and needs no bootstrap. The native generator
and its parameters must already be installed locally. Export paths contain
`descriptor.json`, `zkir/NAME.zkir`, `zkir/NAME.bzkir`, `keys/NAME.prover` and
`keys/NAME.verifier`. The existing downloaded-export `source/NAME.zkir` layout is
also accepted. Source input is limited to 2 MiB, each generated member to 16 MiB, descriptors
to 16 KiB, and the complete encoded publication request to 32 MiB.

The returned 64-character artifact-set ID hashes the generated member manifest.
Source SHA alone does not identify a key recipe. Publication checks native
bundle/derivation/set hashes, pinned v3 profiles, all member sizes/hashes and the
raw descriptor pin. Downloads verify the committed descriptor and selected bytes
before a new local file is finalized. Existing files are never overwritten.
This verifies byte identity and the owner's supplied provenance; it does not
remotely rerun key generation or prove that arbitrary uploaded keys are correct.

Keys last 30 days and may be revoked from the page. A publication already admitted
can finish during revocation. Revocation does not erase immutable R2 objects;
there is no deletion UI in this MVP. Sign-out ends the browser session, while CLI
keys have their own expiry/revocation. GitHub logout does not revoke Forge keys.

## Operator setup

The deployment directory is `integration/cloudflare`. It uses the official `cf`
CLI and Vite plugin; the config binds only D1, private R2 and three app secrets.
Use `npm ci` in that directory for tooling. Development commands still run through
the repository's Nix bootstrap; run the command in the deployment directory after
entering the bootstrap environment. `cf build` produces `.cloudflare/output`.

The dedicated GitHub OAuth app uses homepage `https://zkir.download` and exact
callback `https://zkir.download/auth/github/callback`, public identity only, no
device flow. Capture its credentials locally, never in chat or committed files:

```sh
python3 integration/cloudflare/configure-secrets.py
```

Authorize `cf auth login` for the deployment account. Activate R2 if the account
requires billing setup; do not purchase a Workers paid plan for the initial tiny
proof. Review the current provider allowances before increasing traffic/data.
`cf deploy --secrets-file /absolute/private/registry-secrets.json` provisions the
named D1/R2 bindings and custom domain. Initialize the new database using its
actual returned database ID with `cf d1 query ID --sql SQL`, passing the contents
of `schema.sql` as the SQL argument. Record returned resource identities. The
Worker remains unusable until both schema and credentials are configured.

Before calling it deployed, check actual HTTPS sign-in as owner, refusal of a
different subject, publication of existing qualified 3.0/3.1 exports, and all four
verified downloads from real R2. Local Miniflare tests are not cloud acceptance.

Local implementation checks use actual Miniflare/workerd D1 and R2 with a
mock GitHub provider, plus the real Python CLI and previously qualified v3
exports. Set `FORGE_TEST_EXPORTS` to their parent containing `zkir3/` and `zkir31/`
and run the package's test command. No generation or proofs are run by these
registry tests. The older CLI file-acquisition cleanup limitation (#83) remains
separate. Actual public CLI publication/download checks now pass for all twelve Midnight
DID JSON3.1 sets and one JSON3.0 fixture. See the [publication evidence](evidence/midnight-did-publication-index.json). Real owner GitHub sign-in was subsequently observed in Chrome’s work profile,
with all thirteen published sets and the revoked verification key visible. Full
production readiness is not claimed.

Further hardening, broad admission/quotas, CI expansion, and cloud generation are
later increments. Do not expose local service tokens or the R2 bucket publicly.

## Midnight DID publication

All twelve v1.0.0 DID circuits are stored as Forge-profile ZKIR3.1 sets. The
[index](evidence/midnight-did-publication-index.json) lists their immutable IDs.
For example, after creating your own CLI key and configuring the cloud account:

```sh
python3 zkforge.py --config ~/.config/forge-cloudflare/account.json download \
  73276a6bdd2405545224295170e392a044fceb24a88a754ecab6396b8636a78c \
  prover --output deactivate.prover
```

These regenerated keys differ from the official Ledger9 release keys. Matching
DID binary IR and verified distribution do not establish consumer SDK or
transaction/proof compatibility with that release. Backend pins are unchanged.

## Previous calm UI qualification (historical)

The presentation follows the previously approved Forge UX Pilot direction: warm
off-white, slate typography, restrained indigo and expandable technical detail.
It uses server-rendered HTML, native forms/details and a same-origin stylesheet;
there are no external fonts, scripts, analytics or new runtime dependencies.
Quickstart separates the installed native generator from Python registry commands.
API-key values remain confined to the creation response; examples use a protected
file path and never include the key value. Existing sessions, CSRF, bearer scopes,
backend pins, immutable artifacts, schema and provider resources are unchanged.

The preceding calm UI was deployed at `https://zkir.download` from source
`57b2c42deb3f3c5f0967a9d694156e25d2798583`, Worker version
`dc53441b-30dc-4ad0-8761-29322c46d302`. Actual signed-in Chrome checks cover
artifact browsing/search/details, key metadata and Quickstart. Existing published
sets and descriptor pins are preserved. Presentation tests and real local
workerd/CLI roundtrips pass for both pinned v3 profiles. No new key generation
was part of this UI deployment.
