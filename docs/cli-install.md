# Install the publishing CLI

For macOS or Linux, with Python 3.11+ and GPG:

```sh
curl -fsSL https://zkir.download/install.sh | sh
export PATH="$HOME/.local/bin:$PATH"
zkforge --help
```

To authorize installing missing prerequisites with your **existing** Homebrew or
Debian/Ubuntu package manager:

```sh
curl -fsSL https://zkir.download/install.sh | sh -s -- --install-deps
```

Without that flag, missing prerequisites produce instructions and no package
manager runs. Homebrew itself is not installed. Debian/Ubuntu may ask for sudo
locally. Other systems need manual Python/GPG installation. Windows users can
use a supported Linux environment such as WSL; a native Windows installer is not
provided. No shell profile is edited automatically.

The publishing command is `zkforge`, distinct from the native generator
`zkir-forge`. It uses Python's standard library. No repository clone, bootstrap,
Nix, compiler, native generation stack or third-party Python package is needed.
Build your contract locally or in CI with its existing Midnight toolchain.

## Paths and existing installations

Installed code lives in `~/.local/share/zkir-download/`, with a launcher at
`~/.local/bin/zkforge`. To select different absolute, user-owned directories:

```sh
curl -fsSL https://zkir.download/install.sh | sh -s -- \
  --prefix "$HOME/.local/share/zkir-download" --bin-dir "$HOME/.local/bin"
```

The installer refuses foreign commands, symlink components, modified releases
and unrecognized nonempty prefixes. It holds an exclusive prefix lock, stages
verified files privately, and switches a current pointer only after preparation.
Older installed versions are retained; config, compiler output, native caches and
published data are not deleted. An interrupted initial setup can leave an owned
incomplete file; inspect the reported paths rather than blindly deleting them.
There is no general power-loss, SIGKILL or package-manager rollback guarantee.

The default CLI config is now `~/.config/zkir-download/account.json`.
Existing profiles at `~/.config/forge-cloudflare/` or
`~/.config/midnight-zkir-forge/` are not moved or removed: continue using
`--config /absolute/path/to/account.json`, or explicitly configure a new profile.
No native cache directory is renamed.

## Trust and source provenance

Piping the bootstrap into `sh` trusts this site's HTTPS delivery of that script.
For an inspect-first alternative:

```sh
curl -fsSL https://zkir.download/install.sh -o install-zkforge.sh
# Read the script before executing it.
sh install-zkforge.sh
```

The bootstrap downloads the fixed immutable GitHub release
[`registry-cli-2026.12.21-beta.2`](https://github.com/betsudo/forge/releases/tag/registry-cli-2026.12.21-beta.2).
GPG verifies `SHA256SUMS.asc` in a fresh isolated verification home against the
pinned primary fingerprint `68177A52E5E37FDCF31DAEF04BEFC05538080D6E`.
Invalid, expired and revoked signature statuses are rejected. The script never
imports into your user keyring or fetches a missing verification key.

The signed checksums bind the archive and `source.json`, which records the exact
Git commit and every allowed file's raw SHA-256 and size. The installer checks
those bytes and archive paths/types/limits before activation. The maintainer key
embedded in a downloaded bootstrap is not an independent trust channel; compare
the fingerprint through a channel you trust when establishing publisher identity.
Payload verification does not retroactively authenticate an already executed
bootstrap. Historical beta archives and tags are not overwritten.

For maintainers, `scripts/package-zkforge-cli.py --ref COMMIT --output NEW_DIR`
reads exact Git bytes, never a dirty working copy. Sign `SHA256SUMS` with the
configured full maintainer fingerprint and publish a new immutable release only
after source review and required CI. Regenerate the bootstrap with
`scripts/render-zkforge-installer.py`; CI rejects stale generated copies.

## Connect your account

Sign in at [Forge](https://zkir.download/), open **API keys**, create a key and
save its once-shown value securely. Either select a protected file:

```sh
chmod 600 /absolute/private/forge.key
zkforge configure --server https://zkir.download \
  --api-key-file /absolute/private/forge.key
```

Or set `FORGE_API_KEY` through hidden terminal input or your CI secret store and
select its name:

```sh
zkforge configure --server https://zkir.download --api-key-env FORGE_API_KEY
```

Configuration stores only the origin and credential reference. Never put a key
value in command arguments, source control or logs. Publishing also requires
your existing GPG signing key and its public key registered on the same GitHub
account; the installer does not create or register that identity. Follow the
[publishing guide](contract-publications.md) and [signing guide](publication-signing.md).
