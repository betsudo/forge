# Contributing to Forge

Forge publishes signed Midnight compiler artifacts for apps and proof servers. We welcome small, reviewable fixes, documentation and reproducible bug reports. Be respectful and keep discussions focused on the work. [Support](SUPPORT.md) and [security reporting](SECURITY.md) have different channels.

## Local development

1. Open or select a relevant [issue](https://github.com/betsudo/forge/issues). Discuss compatibility and larger changes before implementing them.
2. Fork and create a `codex/issue-N-description` or other descriptive feature branch. Read `AGENTS.md`, `SPEC.md`, the active OpenSpec change and `docs/PROGRESS.md`.
3. Run `./bootstrap.sh --configure-git` once. Development uses the pinned Nix toolchain through `./bootstrap.sh`; the consumer Python CLI needs neither Nix nor bootstrap.
4. Add a proposal, design, testable requirements/scenarios and tasks under `openspec/changes/` for behavioral changes. Preserve historical evidence and distinguish proposed behavior from shipped behavior.
5. Run checks appropriate to the change. `./bootstrap.sh --check` is the full fast engineering gate; registry commands are below. Documentation-only fixes do not need a full cryptographic qualification. Cache artifacts, never test results.

Registry checks from the repository root:

```sh
./bootstrap.sh -- nix develop --no-update-lock-file ./integration/cloudflare/toolchain -c bash -c '
  set -euo pipefail
  cd integration/cloudflare
  npm ci --ignore-scripts --no-audit --no-fund
  node_modules/.bin/cf build
  node --test --test-skip-pattern="publish both existing qualified v3 exports|original DID compiler bundle" test/*.test.mjs
  cd ../..
  node scripts/check-registry-deployment.mjs
  node --test scripts/test-registry-deploy-guard.mjs
'
```

The two excluded campaigns require separately retained qualified artifact fixtures. State exclusions honestly. Backend/profile changes need exact compatibility evidence and real proof/assertion controls; do not casually update official cryptographic pins or modify Compact in another checkout.

## Commits and pull requests

Use Conventional Commit subjects, your configured OpenPGP signing identity and author-matching Developer Certificate of Origin sign-off (`git commit -S -s`). Every commit and PR must reference a real repository issue with `Refs #N` on its own line. Include `Assisted-by: AI` when applicable. Do not invent an identity or submit an unsigned fallback.

Open a draft PR using the repository template. Explain the problem, resulting behavior, validation and limitations. Keep dependency updates separate where qualification differs. An ADR remains proposed until accepted. Include independent identity/concurrency review for release-affecting artifact or authentication work.

GitHub runs native fast checks, credential-free hosted registry tests, integrity and the aggregate quality gate. Security scanning has its own results. Protected `main` requires current-base quality/integrity checks, signed commits, a PR and resolved conversations. Force pushes, branch deletion and bypass actors are blocked. Required approvals remain zero for the current maintainer model; this does not remove independent review requirements.

After successful checks on an authorized merge to `main`, the production-environment job deploys the exact source to `zkir.download`. Contributors need no production credentials. Ordinary PR jobs have no production environment or Cloudflare token. A failed deployment does not imply rollback; use the operations guide.

## Safe contributions

Never commit API tokens, OAuth secrets, private signing material or private contract sources. Report vulnerabilities privately. Keep source/reference strings untrusted, preserve account isolation and verified immutable bytes, and never replace tests with cached outcomes.
