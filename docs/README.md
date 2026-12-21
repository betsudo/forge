# Forge documentation

Forge hosts signed Midnight compiler artifacts at [zkir.download](https://zkir.download).
Apps and proof servers read published artifacts without Forge credentials.

| Task | Guide |
| --- | --- |
| Install the standalone publishing CLI | [CLI installation](cli-install.md) |
| Publish a complete contract bundle | [Publishing](contract-publications.md) |
| Publish optional sources and imports | [Sources](source-publishing.md) |
| Publish from GitHub CI | [GitHub Action](github-action.md) |
| Operate the hosted registry | [Deployment](registry-deployment.md) |
| Use the explicit read-only Admin switch | [Administration](admin.md) |
| Understand supported pinned profiles | [Compatibility](compatibility.md) |
| Develop and qualify native cache integration | [Repository README](../README.md), [local adapter](providers/local-adapter.md) |
| Contribute or report a security issue | [Contributing](../CONTRIBUTING.md), [security](../SECURITY.md) |
| Deliver a reviewed change | [Delivery](delivery-sdlc.md), [CI gates](ci-quality-gates.md), [review template](factory/pr-review-template.md) |
| Plan security verification | [Security testing](security-testing.md) |
| Inspect current and historical work | [Progress](PROGRESS.md), [roadmap](planning/roadmap.md) |

The preview has15 total account memberships and50GB of retained logical inventory
per account; billing is disabled. Generation stays in the user's existing local
or CI toolchain. Development uses pinned Nix tools through `./bootstrap.sh`;
the publishing Python client does not require bootstrap. Dated local-MVP and
qualification receipts are historical evidence, not current hosted deployment
or universal backend/runtime compatibility claims.
