# Signing a Forge publication

`signing_fingerprint` is the **full primary OpenPGP key fingerprint**, not a
signature, private key, Forge API key or GitHub user ID. For the published
Midnight DID1.0.0 bundle it is:

```text
68177a52e5e37fdcf31daef04befc05538080d6e
```

A usable signing subkey may make the actual signature. `publication.json` names
its primary key; `verification.json` records both the primary and actual signing
fingerprints. Fingerprint letter case does not change the key identity.

## What the CLI signs

`python3 zkforge.py ... publish --from-compiler ...` performs this sequence:

1. Fetch the authenticated publisher's numeric GitHub ID/current login.
2. Verify the complete compiler directory against its original integrity
   manifest, source version, declared file sizes and SHA-256 values.
3. Generate deterministic UTF-8 `publication.json`, schema `forge.publication/v1`,
   containing publisher, contract/version, description, optional repository/full
   revision, compiler/runtime, original compiler-manifest pin and the complete
   file inventory. No volatile timestamp or private credential is included.
4. Sign those **exact raw JSON bytes** through local GPG using the requested full
   primary fingerprint. GPG may select its valid signing subkey.
5. Send the metadata, detached armored signature and validated files to Forge.
   After staged verification, Forge atomically exposes the complete publication.

The equivalent signing operation on an already prepared metadata file is:

```sh
gpg --batch --yes --armor --detach-sign \
  --local-user FULL_PRIMARY_FINGERPRINT \
  --output publication.json.asc publication.json
```

The actual CLI sends the same raw metadata bytes to GPG on standard input and
reads its temporary signature file. It does not modify your GPG configuration,
export your private key or upload it. This command is illustrative; the normal
publisher generates/signs metadata automatically:

```sh
python3 zkforge.py --config ~/.config/forge-cloudflare/account.json --timeout 600 publish \
  --from-compiler /absolute/managed/my-contract \
  --contract-name my-contract --contract-version 1.0.0 \
  --zkir-version 3.1 --description "My smart contract" \
  --signing-key FULL_PRIMARY_FINGERPRINT
```

Find existing keys with `gpg --list-secret-keys --with-subkey-fingerprint`.
Register the **public** key on the same GitHub account before publishing. The full
fingerprint can come from `--signing-key` or `git config user.signingkey` when
that setting contains a full fingerprint; abbreviated key IDs are rejected.
Do not put a private key, passphrase or Forge API-key value in command arguments.
The Forge API key comes from the protected file or explicit environment-variable
reference selected in your CLI configuration. Environment values are not stored
and the selected variable is omitted from Git/GPG children. The API key authorizes
publishing; GPG authenticates the signed content.

## The signature and hash chain

```text
trusted publisher fingerprint
  → detached signature over exact publication.json bytes
  → signed path/SHA-256/byte inventory
  → compiler manifest and every listed artifact
```

The publication ID is SHA-256 of the raw `publication.json` bytes. Its detached
signature is `publication.json.asc`; the signature is not included in the JSON
or its own inventory. The original `compiler/contract-manifest.json` is unchanged
and has its own independently pinned raw SHA-256 for FetchZkConfigProvider.
Neither JSON formatting nor line endings may be changed before verification.
Reformatting the JSON with an editor or `jq` invalidates the detached signature,
even if its parsed values look identical. GPG signatures may differ by signing
time; the publication ID remains tied to metadata bytes, not signature timestamps.

## What Forge verifies

Before admission and public commit, Forge checks:

- Authenticated GitHub numeric account ID equals the signed publisher ID, and
  the signed login matches the observed current login.
- The full primary fingerprint belongs to a usable signing key currently
  registered in that account's public GitHub GPG-key list.
- The detached OpenPGP signature is valid for those exact metadata bytes, using
  the actual signing key/subkey. Invalid, unusable or unregistered keys fail.
- Every staged artifact matches the signed inventory and original compiler
  manifest; verified R2 object versions remain the same at atomic commit.

The expandable **Verified signature** panel shows the observed account, primary
and signing fingerprints, method and check time. `verification.json` preserves
that publication-time record; later GitHub renames, key removals or revocations
do not rewrite an immutable publication. Public read requests do not perform a
new GitHub key-registration check each time.

This is Forge's detached-publication verification. It is separate from GitHub's
commit/tag **Verified** label. It does not prove that the claimed repository
revision produced these artifacts, that a source build is reproducible, or that
keys/contracts are safe and compatible with every application/backend era.

## Independently verify the live DID publication

Download the original raw metadata, signature and public key over HTTPS. No Forge
credential is needed. Use a new local directory so existing files are preserved:

```sh
verification_dir=$(mktemp -d)
base_url=https://zkir.download/102033808/zkir-3.1/midnight-did/1.0.0

curl --fail --silent --show-error --proto '=https' \
  "$base_url/publication.json" -o "$verification_dir/publication.json"
curl --fail --silent --show-error --proto '=https' \
  "$base_url/publication.json.asc" -o "$verification_dir/publication.json.asc"
curl --fail --silent --show-error --proto '=https' \
  "$base_url/signing-key.asc" -o "$verification_dir/signing-key.asc"

gpg --show-keys --with-fingerprint "$verification_dir/signing-key.asc"
```

**Before trusting the key**, compare its full primary fingerprint with an
independently trusted publisher fingerprint and the intended numeric GitHub
account's registered public keys. A key downloaded beside a signature is not,
by itself, proof of the publisher's identity. Check the complete fingerprint,
not a short key ID or just the human-readable key name/email.

For this DID publication, the expected primary fingerprint is the value at the
top of this guide. Once you have established that trust, create an isolated
verification keyring without importing anything into your normal keyring:

```sh
gpg --batch --dearmor --output "$verification_dir/publisher.gpg" \
  "$verification_dir/signing-key.asc"
gpgv --homedir "$verification_dir" --keyring "$verification_dir/publisher.gpg" \
  --status-fd 1 "$verification_dir/publication.json.asc" \
  "$verification_dir/publication.json"

shasum -a 256 "$verification_dir/publication.json"
```

A successful exit and `VALIDSIG` for the expected primary fingerprint verify
these signed bytes. The expected DID publication ID is
`cec27fe0732bbabd573fd4eb76329608730a1451050ad795a0d4acae78e786d4`.
Then compare downloaded artifact sizes/SHA-256 values with the signed inventory,
or use the SDK with the independently trusted compiler-manifest pin.

`gpgv` treats the supplied keyring as trusted and **does not check key expiry or
revocation**. Establish publisher/key trust separately and assess current
revocation policy when needed. Forge's historical registration check and a fresh
GitHub-key check answer different questions.

## Policy and future CI publishing

GPG is currently required for manual complete-contract publishing. A fingerprint
field without a valid signature is insufficient. We retain this policy in the
current UI update. [Issue84](https://github.com/betsudo/forge/issues/84) proposes
GitHub Actions OIDC trusted publishing and organization-owned namespaces, with a
distinct verified-workflow method instead of requiring a personal private GPG key
in CI. Optional source packages/import resolution and related npm/GitHub Packages
links are also recorded there; those publishing options are not implemented yet.
Source publication remains optional. Existing compiler-declared JS/types/maps
remain in the complete SDK bundle; hosting them does not execute or rebuild them.

References: [GnuPG gpgv manual](https://www.gnupg.org/documentation/manuals/gnupg/gpgv.html),
[existing GPG keys and public-key export](https://docs.github.com/en/authentication/managing-commit-signature-verification/checking-for-existing-gpg-keys),
[Forge publication format](contract-publications.md).
