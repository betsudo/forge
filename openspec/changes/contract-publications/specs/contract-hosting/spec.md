# Contract hosting

### Requirement: complete provider bundle
Publications SHALL retain the complete original compiler integrity manifest/info and all declared files with matching hashes/sizes, supported3.0/3.1 source versions and complete prover/verifier/binaryIR circuit triples.

#### Scenario: missing or mismatched compiler file
- **WHEN** a publisher omits or changes a declared file
- **THEN** commit fails without exposing a partial publication or rewriting compiler metadata.

### Requirement: signed publisher provenance
The service SHALL bind publication metadata to the authenticated numeric GitHub account and verify its detachedGPGsignature using a currentlyregistered usable signingkey with fullfingerprints.

#### Scenario: wrong publisher or signature
- **WHEN** a signature is invalid or its primarykey is notregistered to the authenticatedaccount
- **THEN** no publication is admitted and the service never labels it signatureverified.

### Requirement: immutable publication visibility
Semver URLs SHALL never change bytes, and the owner-managed snapshot URL SHALL serve the revision last explicitly committed without caching. Each snapshot revision SHALL also retain an immutable URL for pinned SDK reads. Drafts SHALL be publicly unavailable.

#### Scenario: concurrent release conflict or snapshot change
- **WHEN** different publications compete for one semver or a newer snapshot is committed
- **THEN** one immutable release wins and existing immutable snapshot reads retain their original complete file set.

### Requirement: public SDK transport
Committed artifacts SHALL support public GET/HEAD/OPTIONS with browserCORS, correctMIME, genuine404 for missingfiles and verified exactbytes; publishing and credentialmanagement SHALL remain authenticated.

#### Scenario: real FetchZkConfigProvider consumer
- **WHEN** the provider uses an immutablebaseURL with defaultintegrity and independently pinnedmanifestSHA
- **THEN** prover/verifier/binaryIR/runtime reads succeed for the qualifiedbundle, while corruptbytes/wrongpins/missingfiles fail.

### Requirement: publication oriented account UI
The UI SHALL show owned contract releases, version/ZKIR/publisher/signature/provenance metadata and providerURL/SDKsetup as primary actions.

#### Scenario: owner browses a contract publication
- **WHEN** the owner opens a publishedrelease
- **THEN** the complete contract is presented once with metadata and immutableproviderURL, and manual per-circuitdownloads are not primary actions.
