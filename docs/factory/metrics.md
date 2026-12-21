# Evidence and delivery measurements

Record exact source/base, task scope, observed outcomes, executed commands and
platform, elapsed time, raw output location, review findings and resource
disposition. Retain failed, interrupted and superseded attempts alongside the
successful correction. A later pass never changes an earlier failure's result.

Report model usage only when the actual runner provides it. Preserve separate
input/output/cache-read/cache-write buckets and label unavailable fields unknown.
Deduplicate task/run IDs in cumulative reports. Do not reconstruct token counts,
timings, savings or acceptance from filenames, output size or an exit code.

Private factory receipts may be inspected locally. No public `factory_metrics.py`
renderer or universal measurement service is shipped by this guide; there is no
instruction to run an absent tool. Pi/factory helpers are optional owner-driven
engineering tools, not runtime dependencies or permission to start supervision.

Artifact reuse, source review, current-head CI, real proof qualification and live
rollout are different observations. Reuse old evidence only for explicitly
byte-identical components, with platform/scope limitations. A cached artifact
never means its consumer test has passed. Logical inventory, physical storage,
network transfer and billable usage must be measured and labeled separately.
