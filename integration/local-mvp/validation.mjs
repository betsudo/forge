const HEX64 = /^[0-9a-f]{64}$/;
export const MEMBER_LIMIT = 2 * 1024 * 1024;
export const DESCRIPTOR_LIMIT = 16 * 1024;
export const KINDS = Object.freeze(["source", "binary_ir", "prover", "verifier"]);
export const PROFILES = Object.freeze({
  "zkir3": {
    "selector": "zkir3",
    "minor": 0,
    "format": "midnight-zkir-v3-json",
    "profile": "zkir3-3a7ae036/zkir-3.0.0-rc.1/transient-2.1.0/base-1.0.0/serialize-1.1.0/proofs-0.7.1/circuits-6.1.0/stdlib-1.1.0/curves-0.2.0/ir-source-v3-generic/forge-recipe-v1",
    "sourceRevision": "3a7ae0361d03e6eed4fc91e31f6600f334f605d5",
    "ledgerRevision": "3a7ae0361d03e6eed4fc91e31f6600f334f605d5",
    "verifierTag": "verifier-key[v6]"
  },
  "zkir31": {
    "selector": "zkir31",
    "minor": 1,
    "format": "midnight-zkir-v3.1-json",
    "profile": "zkir31-e82d81d2/zkir-3.1.0-rc.1/transient-3.0.0/base-1.1.0/serialize-1.2.0/proofs-0.8.2/circuits-7.2.4/stdlib-2.3.5/curves-0.3.1/ir-source-v3-generic/forge-recipe-v1",
    "sourceRevision": "e82d81d25aabcc5f5092e2bd559083487f577914",
    "ledgerRevision": "9a8777c4d035fc7f38ae286bcf5f8656668efd9f",
    "verifierTag": "verifier-key[v7]"
  }
});
export function profileForSelector(selector) {
  if (!Object.hasOwn(PROFILES, selector)) throw new Error("unsupported_zkir_version");
  return PROFILES[selector];
}
export function profileForDescriptor(descriptor) {
  const version = descriptor?.input_version;
  if (version?.major !== 3 || ![0, 1].includes(version?.minor)) throw new Error("unsupported_zkir_version");
  const spec = profileForSelector(version.minor === 0 ? "zkir3" : "zkir31");
  const record = descriptor?.record;
  if (descriptor.input_format !== spec.format || record?.format !== spec.format) throw new Error("unsupported_zkir_version");
  if (descriptor.materialized === true) {
    const worker = record.worker;
    if (record.profile !== spec.profile || record.ledger_revision !== spec.ledgerRevision || !worker || Object.keys(worker).sort().join() !== ["profile", "source_revision", "build_fingerprint", "executable_sha256"].sort().join() || worker.profile !== spec.profile || worker.source_revision !== spec.sourceRevision || !HEX64.test(worker.build_fingerprint || "") || !HEX64.test(worker.executable_sha256 || "")) throw new Error("invalid worker profile");
    const expected = { binary_ir: "ir-source[v3-generic]", prover_key: "prover-key[v7](ir-source[v3-generic])", verifier_key: spec.verifierTag };
    if (!descriptor.serialization || Object.keys(descriptor.serialization).length !== 3 || Object.entries(expected).some(([k,v]) => descriptor.serialization[k] !== v) || descriptor.keygen_recipe !== "library-keygen/default-options/no-rng") throw new Error("invalid serialization recipe");
  }
  return spec;
}

const encoder = new TextEncoder();

export function descriptorBytes(value) {
  return encoder.encode(JSON.stringify(value));
}

export async function sha256Hex(bytes) {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((x) => x.toString(16).padStart(2, "0")).join("");
}

export function tupleFromDescriptor(descriptor) {
  const record = descriptor?.record;
  const tuple = [record?.bundle_id, record?.derivation_id, record?.artifact_set_id];
  if (!tuple.every((part) => typeof part === "string" && HEX64.test(part))) throw new Error("invalid artifact tuple");
  return tuple;
}

function member(value, kind, limit = MEMBER_LIMIT) {
  if (!value || value.kind !== kind || !HEX64.test(value.digest) || !Number.isSafeInteger(value.size) || value.size < 0 || value.size > limit) {
    throw new Error(`invalid ${kind} metadata`);
  }
  return { kind, digest: value.digest, size: value.size };
}

export function validateDescriptor(descriptor, encoded = descriptorBytes(descriptor), memberLimit = MEMBER_LIMIT) {
  if (!(encoded instanceof Uint8Array) || encoded.byteLength > DESCRIPTOR_LIMIT) throw new Error("descriptor exceeds 16KiB");
  if (!descriptor || descriptor.schema !== 1 || descriptor.materialized !== true || !descriptor.record || descriptor.record.schema !== 1) {
    throw new Error("descriptor is not materialized");
  }
  profileForDescriptor(descriptor);
  tupleFromDescriptor(descriptor);
  const source = member(descriptor.record.source, "source", memberLimit);
  if (!Array.isArray(descriptor.record.artifacts) || descriptor.record.artifacts.length !== 3) throw new Error("descriptor requires three generated members");
  const generated = new Map(descriptor.record.artifacts.map((item) => [item?.kind, item]));
  if (generated.size !== 3) throw new Error("duplicate artifact kind");
  const members = { source };
  for (const kind of KINDS.slice(1)) members[kind] = member(generated.get(kind), kind, memberLimit);
  const identities = new Set(KINDS.map((kind) => `${members[kind].digest}:${members[kind].size}`));
  if (identities.size !== KINDS.length) throw new Error("artifact metadata must be distinct");
  return members;
}

export function objectKey(tuple, kind, digest) {
  if (!KINDS.includes(kind) || !HEX64.test(digest)) throw new Error("invalid object key");
  return `sets/${tuple.join("/")}/objects/${kind}/${digest}`;
}

export function descriptorKey(tuple) {
  return `sets/${tuple.join("/")}/descriptor.json`;
}

export function parseRoute(pathname) {
  const match = /^\/sets\/([0-9a-f]{64})\/([0-9a-f]{64})\/([0-9a-f]{64})\/([0-9a-f]{64})\/(descriptor|source|binary_ir|prover|verifier)$/.exec(pathname);
  return match && { tuple: match.slice(1, 4), pin: match[4], kind: match[5] };
}

export async function readBounded(object, cap, label) {
  if (!object) throw new Error(`${label} missing`);
  if (Number.isFinite(object.size) && object.size > cap) {
    // Await cancellation too: unresolved storage still owns the reader lease.
    if (object.body?.cancel) await object.body.cancel();
    throw new Error(`${label} oversized`);
  }
  if (!object.body?.getReader) throw new Error(`${label} has no readable body`);
  const reader = object.body.getReader();
  const chunks = []; let length = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      if (!(value instanceof Uint8Array) || value.byteLength > cap - length) {
        await reader.cancel();
        throw new Error(`${label} oversized`);
      }
      length += value.byteLength; chunks.push(value);
    }
    const bytes = new Uint8Array(length); let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    return bytes;
  } finally { reader.releaseLock(); }
}
