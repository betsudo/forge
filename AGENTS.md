# Midnight ZKIR Forge

Read SPEC.md, CONTRIBUTING.md, the active openspec/changes contract and docs/PROGRESS.md. Build a local artifact cache first.
Owner amendment (2026-12-14): retire Ledger8/ZKIR v2 native support entirely.
Support only the existing pinned JSON3.0 and JSON3.1 worker graphs; preserve
their backend and serialization pins. Keep historical evidence and unsupported
stored bytes; source retirement does not authorize data deletion. Ledger9
transaction support stays deferred. Do not modify Compact or any other checkout.
Run through ./bootstrap.sh; Nix owns the toolchain. Default cache is
~/.midnight-zkir-forge, overridable with --cache-dir or MIDNIGHT_ZKIR_FORGE_DIR.
Cache artifacts, never test outcomes. Verify bytes on hits; preserve actual
verifier identities through eviction. Keep tests executing proofs/assertions.
One local writer and one backend generation at a time initially. Delegate
independent review when useful; independent identity/concurrency review is
required before release readiness. No supervision loop until owner asks.
Owner authorized preparing basic CI/Pages workflows, HTTP and container packaging
in issue #4. Keep validation local for this increment. No push, merge, workflow
dispatch, deployment, releases or credential mutations without further direction.
Conventional GPG-signed commits with DCO using configured identity only;
include Assisted-by: AI. ADRs remain proposed until owner acceptance.
Private vault paths are research inputs, never runtime dependencies.
