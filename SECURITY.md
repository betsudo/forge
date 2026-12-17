# Security policy

Report suspected vulnerabilities privately through [GitHub private vulnerability reporting](https://github.com/betsudo/forge/security/advisories/new). Do not publish credentials, private contract sources or exploit instructions in public issues. Include the affected commit/URL, a minimal sanitized reproduction and the impact. There is no guaranteed response SLA or bug bounty.

The hosted preview and current `main` receive security fixes. CLI releases are prereleases; use the documented signed release and verify its checksums. Historical native binaries and unsupported ZKIR versions are not covered by a blanket compatibility promise.

Forge verifies signed publisher metadata and stored artifact integrity. This does not prove a contract is safe, that optional sources reproduce its artifacts, or that a third-party compiler is trustworthy. Pin the immutable provider URL and independently trusted compiler manifest hash in consumers.

See [security testing](docs/security-testing.md), [operations and deployment](docs/registry-deployment.md), and the [hardening tracker](https://github.com/betsudo/forge/issues/89). Automated scans do not replace threat modeling or independent review. Known dependency findings and interruption-cleanup limitations remain tracked until explicitly resolved.
