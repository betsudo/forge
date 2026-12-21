# Exact-source review template

```text
Issue and acceptance scope:
Repository / PR:
Base / head / merge base:
Changed files and protected compatibility boundaries:

Verdict: PASS / REQUEST_CHANGES / NO_VERDICT
Blocking findings (priority, file:line, trigger, actual impact, required correction):
Nonblocking limits or follow-ups:
Disposition of earlier findings and failed attempts:

Checks actually executed (command, source, platform, result):
Saved evidence inspected but not rerun:
Not executed / missing prerequisites / external credentials:
Independent identity/concurrency review:

Current CI and unresolved review conversations:
Deployment or release status (separate from source verdict):
Owned resource cleanup/defer:
```

A commit identifies the reviewed state; a hash alone is not a review. Inspect
callers, persistence and interruption boundaries, not isolated hunks. A new head
requires review of the changed boundary and integration base. Distinguish actual
proof/refusal execution from receipt validation or stored artifacts. Missing
review output is no verdict even when the external process exits zero.
