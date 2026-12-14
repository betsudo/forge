# Repository branch governance (#73, #74)

The owner authorized configuring branch protection and creating CODEOWNERS on
2026-12-14. Restore the existing trusted-base metadata gate under a narrowly
scoped Actions event policy, then enforce healthy stable delivery checks and
signed PR-based integration on main and the reserved release/* namespace.
Declare the two verified repository administrators as owners of all files,
including ownership and trusted policy definitions themselves.

This increment changes governance/configuration and its documentation only.
It does not publish the locally accepted application/harness implementation,
merge unrelated documentation PR76, upgrade dependencies, deploy, create
credentials, add a supervisor or run local native proofs/builds.
