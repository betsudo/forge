# Security testing and preview release gates

This is a test plan and a record of coverage boundaries, not a penetration-test certificate. No scan proves the absence of vulnerabilities. Keep exact source, environment, commands, actual findings and remediation evidence with each campaign.

## Existing controls and automated checks

Protected main and release branches require signed commits, PRs, resolved conversations, strict GitHub Actions integrity/quality checks, and disallow bypass actors, force pushes and deletion. Current CI runs fast native checks, actionlint, Clippy, registry protocol tests and deployment authority guards. Independent identity/concurrency review remains required for release readiness.

The Security workflow scans JavaScript/TypeScript, Python and Actions with the extended CodeQL suite on PRs, main and weekly. Dependency review rejects newly introduced moderate-or-higher vulnerable dependencies. Treat actual runs and alerts as evidence; a workflow file alone is not a successful scan. Ordinary scans receive no production environment or credentials.

GitHub secret scanning, push protection and private vulnerability reporting are enabled. Provider-pattern scanning may miss Forge-issued tokens; the local Forge-key scanner supplements it. Never print a detected secret in a log or issue. Dependabot proposes updates; it does not automatically merge or change qualified crypto pins.

Rust is now supported by CodeQL, but its no-build mode can run build scripts and compile procedural macros. Qualify a separate resource-bounded Rust campaign before claiming Rust CodeQL coverage. Current Rust Clippy/proof controls are not substitutes for that campaign. Five dependency alerts observed on2026-12-17 require reachability triage, including the provider npm graph and the pinned3.1 worker rustls graph. Do not blanket-ignore or casually upgrade official backend pins.

## Bounded penetration-test campaign

Use disposable local Miniflare D1/R2 and synthetic GitHub identities/signers first. Staging needs separately identified isolated resources. An initial staging campaign is capped at200 requests,1request/second, no generation, no DDoS/load tests, credential stuffing, third-party GitHub attacks or destructive production scanner. Production checks are short authorized-owner and public read-only smoke tests. Expanding that scope requires an explicit new test plan.

| Priority | Scenario | Required outcome |
| --- | --- | --- |
| P0 | Two tenants, orphan/revoked/expired keys, mixed cookie/bearer, session rotation, CSRF/Origin, one-use OAuth state | No foreign data access, mutation or credential minting; live authority at mutation boundaries |
| P0 | Last membership slot and storage allowance, same/different-ID races, legacy route, interrupted uploads, old snapshots/drafts | At most15 members; atomic50GB reservations; no double charge, unsafe refund or R2 write before admission |
| P0 | Altered signed metadata, wrong GitHub signer, switched file bytes/receipts, incomplete commit, snapshot alias races | No visible incomplete publication or immutable overwrite |
| P1 | Traversal/encoded paths, duplicate JSON, chunked/oversized bodies, disconnects, lost responses | Bounded refusal and safe retained uncertainty, no traversal or automatic mutation retry |
| P1 | SDK GET/HEAD/OPTIONS, CORS/cache, manifest pin and both supported versions | Public credential-free exact bytes, no challenge HTML, correct snapshot versus immutable caching |
| P1 | Malicious labels/source links, key-page lifecycle, logout/expiry races | Safe text/links, no secret persistence or restored private content |
| P1 | SQL/deploy failure, stale main, expired deploy token, compatible rollback and isolated restore | Fail closed, actual Worker version recorded, no destructive automatic rollback or data loss |

Release gate: no unresolved critical/high findings; other findings explicitly triaged with tested boundaries. Keep [CLI cleanup limitation83](https://github.com/betsudo/forge/issues/83), dependency findings and restore-drill work visible. A clean static scan is not an end-to-end SDK/proof qualification.

## Cloudflare defenses without another paid product

Workers Paid is not a Pro zone/WAF subscription. Inspect the actual zone and existing rules before changing them. Free-zone options include the Free Managed Ruleset, custom rules and one IP-based rate-limit rule. A narrow `/auth/github/start` rule can protect OAuth/D1 admission; shared-IP users and approximate edge counters need consideration. It is not a substitute for transactional account quotas or a strict spending ceiling.

Keep machine-readable public SDK routes and authenticated CLI uploads free of challenge pages. Do not enable domain-wide Bot Fight Mode casually: it cannot be scoped or skipped like endpoint-specific rules and may break API/SDK consumers. Turnstile can later protect browser-only forms with server-side verification, after a separate integration/CSP test.

Sources checked2026-12-17: [Cloudflare rate limiting](https://developers.cloudflare.com/waf/rate-limiting-rules/), [Bot Fight Mode limitations](https://developers.cloudflare.com/bots/get-started/bot-fight-mode/), [DDoS protection](https://developers.cloudflare.com/ddos-protection/), [Turnstile plans](https://developers.cloudflare.com/turnstile/plans/), [CodeQL availability](https://docs.github.com/en/code-security/concepts/code-scanning/codeql/codeql-code-scanning), [Rust analysis behavior](https://docs.github.com/en/code-security/reference/code-scanning/codeql/build-options-for-compiled-languages).
