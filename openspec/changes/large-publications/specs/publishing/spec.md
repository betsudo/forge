# Large publishing

### Requirement: actionable compiler input
The CLI SHALL distinguish missing/file/symlink/oversized inputs and suggest only
bounded explicit complete child directories without selecting them automatically.
#### Scenario: managed parent or large compiler info
**WHEN** managed is selected or valid compiler JSON exceeds128KiB but not2MiB
**THEN** the user receives correct directory choices or valid original JSON is
accepted, with truthful per-file bounds for oversized data.

### Requirement: bounded original-byte transport
The client and service SHALL support512MiB/file,32GiB/bundle,1024files while
preserving signed original hashes, finite timeouts and bounded per-request memory.
#### Scenario: large complete contract
**WHEN** an authorized account uploads a large declared file using8MiB parts
**THEN** every stored part and full final file is validated before its receipt and
public commit; missing/corrupt/truncated parts cannot create published success.

### Requirement: owned durable admission
Upload sessions SHALL bind immutable account/publication/file identity and enforce
live authority, quota, finite active staging and idempotent same-content retries.
#### Scenario: replay, revocation, foreign session or uncertain completion
**WHEN** a request repeats, loses authority, crosses accounts or has unknown outcome
**THEN** only its authorized identical state can resume; ambiguity never bypasses
verification or overwrites/deletes a live immutable publication.

### Requirement: SDK-compatible streamed reads
Large public files SHALL stream only from their verified version/ETag/size receipt
with correct MIME/length/hash ETag/CORS and bounded single-range/HEAD behavior.
#### Scenario: app/proof-server read
**WHEN** FetchZkConfigProvider retrieves a large key with its trusted manifest pin
**THEN** original bytes are returned without Worker whole-file buffering; a changed
stored version fails, and default SDK integrity is not disabled.

### Requirement: explicit capacity and migration
Quota SHALL stay3GB by default, with closed explicit25GB operator overrides for
the owner's two stable account IDs, and consistent atomic accounting/display.
#### Scenario: deploy or quota exhaustion
**WHEN** applying additive multipart schema or reserving capacity concurrently
**THEN** historical data survives migration and replay, over-cap claims fail before
staging, and invalid operator/accounting state is unavailable rather than zero.
