# Closed factory metrics

> **Availability:** `scripts/factory_metrics.py` is qualified in local delivery
> `35e4ef3`; it is not included in this documentation-only PR or the audited
> remote main `1c11aa0`. Use this as the reporting contract until the implementation
> is separately published. The linked GitHub reports are already available.

`scripts/factory_metrics.py` validates and renders the version 1 normalized SDLC
report qualified under the local `openspec/changes/factory-metrics-delivery/` contract. It is a local,
Python-standard-library utility. It reads only the explicit input/context files,
never paths from their payload. It does not discover raw receipts, credentials,
GitHub state or the network.

```sh
./bootstrap.sh -- python3 scripts/factory_metrics.py validate report.json --context context.json
./bootstrap.sh -- python3 scripts/factory_metrics.py render report.json --context context.json
./bootstrap.sh -- python3 scripts/factory_metrics.py plan report.json --context context.json
```

The operator supplies a normalized report and a fresh (at most 300 seconds old)
same-repository context assembled from actual Git and GitHub state. The validator
checks the closed assertions and consistency; it cannot authenticate an API
snapshot or prove that a supplied receipt digest is truthful. Inputs must be
regular files and are bounded to 256 KiB for the report and 64 KiB for context.
Invalid input produces no stdout. Public output is bounded to 32 KiB.

The renderer exposes only allowlisted identifiers and aggregates. Canonical Pi
leaf records with identical normalized fields, including ID and receipt digest,
count once; conflicting copies fail.
One raw receipt digest assigned to different canonical IDs also fails: a parent
or index alias cannot become a second invocation. Independent leaf records need
distinct receipt digests as well as distinct canonical IDs.
Unknown measurements stay unknown, zero stays zero, and token buckets remain
separate by configured provider. Phases can overlap and are never summed into
wall time. It does not infer cost, human/desktop effort, whole-issue duration, or
observed runtime identity. Historical failed/rejected effort remains history and
cannot satisfy current lifecycle gates.

A local lane explicitly renders PR, merge base, and CI as N/A with
`local-only-no-pr`; it never fabricates a PR. A PR lane requires an actual matching
same-repository issue and PR context whose body contains standalone `Refs #N` for
the primary issue. Dirty source requires a byte-inventory digest.

## Operator-only publication

`plan` emits bounded JSON, not a request. It binds the issue and optional PR
destinations, full source head and candidate, fresh check time, rendered-body
digest, and this stable marker:

```text
<!-- forge-metrics:v1:betsudo-forge:issue-N:candidate-SHA64 -->
```

Before publishing, the authorized operator re-fetches context, validates again,
and checks the exact issue/PR destinations and standalone primary issue link.
The comment payload is `marker + "\n\n" + rendered_body`; `body_sha256` covers
the rendered body, while the plan binds the marker separately. With no owned
marker match, create one comment; with one match, skip identical content or
update that comment; multiple matches require inspection rather than another
post. Never update another author's comment. A new candidate gets a new marker;
old history is retained. Reports may contain cumulative history: never add
report totals across comments; union canonical leaf identities instead.
Any changed source, destination, or later race invalidates the plan and requires
fresh validation and review. The utility and Pi never post or receive credentials.

The [actual H03 report](https://github.com/betsudo/forge/issues/62#issuecomment-7607536704)
was validated and published by the coordinator against frozen source `9cda49e`.
Its lifecycle records the reviewed state at publication. The
[coordinator acceptance](https://github.com/betsudo/forge/issues/56#issuecomment-7607739044) separates source
acceptance, controlled exercises, rejected history and the later docs head.
