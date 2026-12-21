# Design

Reject nonexistent, non-directory and symbolic compiler paths distinctly. When
managed contains complete nonsymlink child roots, suggest bounded explicit
--from-compiler choices; never silently select a contract. Check both metadata
files using their own2MiB bound and name/observed/allowed size in errors.

Python uses one O_NOFOLLOW regular FD with pre/open/post inode,size,mtime,ctime
checks, bounded reads and streaming SHA256. Preserve compiler-manifest hashes,
source version checks and signed inventory. Large files use8MiB chunks; rerunning
publish explicitly resumes an identical account/publication/file session without
automatic POST retries. Finite overall timeout is explicit; long uploads can use
up to24hours. The installed client and customer Action share transport behavior.

D1 sessions bind account,publication,path,expectedSHA/bytes,random staging key and
server-created R2 upload ID. Parts bind index,SHA/bytes and returned ETag. Bound
active sessions/staged bytes and history; logical storage reserves before R2.
Confirmed identical part retries are safe; a pending remote outcome is not
redispatched because opaque provider ETags can change. Explicit abort/restart can
recover that file while retaining confirmed completed files. Changed content
conflicts. Atomic completion
admission requires every contiguous part receipt and current publish authority.
Already dispatched identical part writes are not fenced by this SQL transition.

Complete multipart only at a unique private staging key. Promote using a known-
length stream, expectedSHA and conditional final write; stream-verify final
SHA/length and pin actual version/ETag before admitting the existing file receipt.
Ambiguous outcomes remain pending/reconcilable, never published success. Explicit
abort/cleanup touches recorded staging only, never final files or reservations.
Revocation is checked at operation/part/completion/receipt/commit boundaries;
inflight R2 operations are not retroactively cancelled. An ambiguous empty remote
create can leave a zero-data MPU for operator/provider lifecycle cleanup; no part
can be admitted before its upload ID is persisted. Abort of an in-flight complete
can leave verified private final bytes, but cannot admit a receipt/publication;
final immutable objects and quota reservations are never deleted by abort.

Public large reads validate immutable receipt+R2version/ETag/size then stream the
object; SDK default original-manifest verification remains enabled. This is
verified-at-upload immutable storage, not a full server hash before every GET.
Bounded single-range/HEAD/CORS behavior is explicit. Small reads keep current
full-byte verification. Raise no zone body/memory limit and add no paid product.

An explicit repeatable D1 migration adds sessions/parts and replaces the historical
usage view's hardcoded limits. Apply/read back before main deployment; no data
deletion or silent CI migration. The50GB default applies to every account and is consistently used by atomic
SQL reservation, API, account display and admin reporting. No owner-ID special case.

Cloudflare constraints: [request/memory limits](https://developers.cloudflare.com/workers/platform/limits/),
[multipart](https://developers.cloudflare.com/r2/api/workers/workers-api-reference/),
[stream hashes](https://developers.cloudflare.com/workers/runtime-apis/web-crypto/).

Completing abort requires a server-observed unique terminal staging object. If
completion is unresolved, retain debt and refuse abort; the SQL admission also
refuses stale-open requests racing a completion claim. Corrupt completed staging
can still be explicitly aborted without deleting final objects or reservations.
