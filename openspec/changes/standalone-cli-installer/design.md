# Design

Keep the native zkir-forge installer, cache, toolchain and release untouched.
Install zkforge in a separate user-owned prefix and bin directory. The public
/install.sh is generated from canonical local sources and a fixed maintainer
public key/version. Its initial execution trusts HTTPS delivery of this bootstrap;
the payload signature does not retrospectively authenticate that execution.

Require Python3.11+ and GPG. Default checks do not install system packages;
--install-deps explicitly opts into fixed existing brew/apt commands and then
rechecks prerequisites. Unsupported hosts receive actionable instructions. No
private signer generation/import, account enrollment, credential/config creation,
native compiler/proof stack or automatic shell-profile mutation is performed.

The private download stage uses finite HTTPS-only standard-library transfers
(the outer acquisition command uses curl). Verify signed
SHA256SUMS in an isolated verification home against the configured full primary
fingerprint; bind archive/source.json and a closed source inventory before any
payload execution. Bound compressed/uncompressed bytes, tar count/path/type and
per-file digest/size. Never accept archive links or scripts supplied by metadata.

Stage verified code privately under an exclusive user-prefix lock. Use immutable
version directories and an owned stable launcher/current pointer. Refuse foreign
commands/prefixes, retain config/data and avoid unsafe overwrite/partial activation.
Interrupted or uncertain setup must retain a truthful diagnostic; no universal
SIGKILL/power-loss or unrelated package-manager transaction rollback is claimed.

Protected source/CI precedes a new source-bound archive and actual private-prefix
public install/readback. Public guide describes file/env credentials and existing
user GPG registration as human steps. No new service or crypto/backend pins.

Owner's directory clarification: the new default install/config directory is
zkir-download, including documentation and public quick start. Existing explicit
config paths remain valid; no existing directory or native cache is moved/deleted.
