# Node provider update

The Node provider uses5.0.0-rc.4. Fetch remains5.0.0-rc.2 and the existing
Compact runtime, ledger, worker and serialization pins are unchanged. The Node
update introduces typed configuration/argument errors; it does not change the
artifact read or manifest verification algorithms.

The [retrieval receipt](../evidence/provider-node-rc4-retrieval.json) compares rc2
and rc4 against the same original manifest-bound Midnight DID artifacts. Both
return identical binary IR/prover/verifier bytes, report the artifacts' actual
runtime0.21.0, and reject wrong pins, corruption, missing files/manifests, bare
keys and unsafe names. Empty registry discovery now gives `ConfigurationError`.

This comparison neither imports contract JavaScript nor generates keys/proofs.
It is not a new full Compact0.35/runtime0.20 execution or transaction qualification.
The existing compiler/provider proof harness retains its assertions; future full
runs record the actual package versions instead of a hardcoded SDK label.

To repeat retrieval checks with an independently pinned compiler bundle and a
new owned scratch directory, use the explicit interface in
`integration/providers/check-node-retrieval.mjs`. Supply the provider module,
bundle, circuit, original manifest SHA-256, actual artifact runtime, expected
empty-registry error and scratch parent. Compare rc2 and rc4 in separate locked
dependency installations; never relabel an artifact's runtime to match a package.
