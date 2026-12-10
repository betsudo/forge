# Forge distribution backlog

Current batch: 2026.12 local publish/fetch. Calendar labels are planning scope,
not a public release or a deadline. See the [contract](../../openspec/changes/hosted-publish-build-serve/proposal.md).
GitHub anchors are existing issues; these local Fxx cards are not new issue IDs.

| Card | Owner | Outcome and exit checks | Dependency / state |
| --- | --- | --- | --- |
| F01 / #4 | forge-engineer; architect coordinates current Pi iteration | Document and qualify local complete compiler publication + authenticated SDK fetch. Exact manifest, actual proof/negative controls, corruption refusal/recovery, repeat publication, owned cleanup. | Locally qualified at 99f069e; Counter JSON3.1 only. See evidence index. |
| F02 / #8 | forge-cloudflare | Private R2 + Worker code/config proposal; immutable descriptor commit, conditional object writes, publisher/reader roles, large-file streaming and local storage-adapter tests. | F01 interface accepted; no deployment. |
| F03 / #5, #8 | both, separate worktrees | Exact staging SDK HTTPS, auth, CORS if browser, range/conditional/slow transfer and recovery with real proofs. | F02, exact account/environment/cost/rollback approval. |
| F04 / #8 | forge-engineer + infrastructure review | Native Linux key-build jobs, exact recipes/SRS, D1 leases/fencing/idempotence, resource and failure tests; no automatic compiler-release publication. | Publish/fetch qualified; separate admission. |
| F05 / #11 | product manager + engineer | Installer-to-consumer operator walkthrough, observability and retention, platform qualification and reviewed release plan. | Local evidence first; publication separately authorized. |
| Later | designer | Website publisher/consumer UX and accessibility. | Future website milestone. |

F01 may ship as a runbook and executable qualification improvement if the
existing API already fulfills the behavior. Reuse publish-view/verify-view/serve;
do not add a redundant transport or fabricated compiler manifest.

Every admitted card records an immutable base/head, sole mutation owner,
worktree, selected checks, resource bounds and handoff. No Compact changes,
hosted trial, main merge, credentials, deployment or CI acceleration. A future
worker claims one card before editing; no shared mutable checkout.
