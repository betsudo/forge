# Local factory

Current hosted delivery uses protected PRs, issue-linked signed commits, independent
review, security/quality CI and guarded automatic main deployment. See
[delivery](../delivery-sdlc.md), [review template](pr-review-template.md) and
[measurement limits](metrics.md). The bootstrap narrative below is historical;
it does not describe current GitHub activation or authorize new cloud actions.

## Historical factory bootstrap

Adapted from the factory knowledge base and Oxid, with one local writer.
The Nix lock owns Pi, Node and Rust versions. Rust 1.98.1 uses the pinned
rust-overlay binary distribution; nixpkgs follows the Oxid factory baseline. Use `./bootstrap.sh --pi`.
External extensions/skills/prompts are disabled at launch to avoid startup
mutations and inheriting a hosted delivery loop. No extra Pi packages are
needed for this initial loop. Authentication stays in the existing user store.

Each iteration records scope, commands, actual evidence, gaps and next slice
in docs/PROGRESS.md. The first two iterations are bootstrap/compatibility and
local cache. No GitHub claims, PRs, automated merges or persistent supervisors
are activated. Remote coordination and production factory gates remain future
work. Missing usage counters are unknown, never reconstructed estimates.

`./bootstrap.sh --configure-git` enables local commit policy hooks and signed
commits using the existing configured identity/key. It never creates an identity.

`./bootstrap.sh --audit-pi` checks runtime and machine-readable local policy.
`./bootstrap.sh --check` runs the selected local engineering checks.
The broader Oxid factory has not been ported or qualified in full.

V3 is built as `workers/zkir3`, an independent Cargo workspace and lockfile,
and installed alongside the CLI by the same Nix package. The local check builds
and lints both graphs without merging their source dependencies.

## Owner-driven Pi loop

The operator converts one owner request into a short Markdown work item outside
the checkout. Run one role through pinned Pi:

    ./bootstrap.sh --factory product-manager /absolute/path/to/work-item.md
    ./bootstrap.sh --factory developer /absolute/path/to/work-item.md --seconds 600
    ./bootstrap.sh --factory reviewer /absolute/path/to/review-item.md
    ./bootstrap.sh --factory cloudflare /absolute/path/to/hosting-item.md
    ./bootstrap.sh --factory designer /absolute/path/to/website-item.md

Developer requires a clean linked codex/ issue worktree containing this
configuration. Record the exact base and checks in the task. The operator runs
Nix checks, signs commits, prepares exact-head review evidence and handles
authorized GitHub or cloud writes. Only developer receives edit/write tools;
no role receives Bash. Tool selection is not a filesystem sandbox. Use trusted
tasks and inspect the diff. Cloudflare loads the required tracked skill and
prepares configuration and deployment plans. The designer is for a later website
milestone.

One shared Git-directory lease serializes runs across worktrees. Each run
records elapsed time, heads, turns, tools, errors and available token buckets in
a private aggregate receipt under `$(git rev-parse --git-common-dir)/forge-factory/`. Unknown usage is null. The runner bounds wall time
and stops the process group on interruption or timeout. No saved Pi session or
named raw transcript. Review the final response before copying it anywhere.

For each delivered issue record selected gates, exact tested/reviewed head,
results, retries and next action. Compare comparable receipts; change one
reversible knob for a confirmed issue, then remeasure. No timers, Paperclip,
extra Pi packages or background supervision. See [backlog](backlog.md).

## Initial measurement

A read-only product-manager run on Pi 0.84.0 correctly selected the JSON 3.1
publish-and-fetch slice and a real proof acceptance check. It took 18.121 s,
3 turns and 10 tool calls, with no tool errors. Pi reported 31,214 input, 557
output, 23,680 cache-read and zero cache-write tokens in separate buckets.
This is one smoke observation, not a delivery baseline. Keep future task
briefs narrow and compare like-for-like receipts before changing model or
thinking defaults.
