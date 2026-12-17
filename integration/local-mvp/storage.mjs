import { DESCRIPTOR_LIMIT, KINDS, MEMBER_LIMIT, descriptorKey, objectKey, readBounded, sha256Hex, tupleFromDescriptor, validateDescriptor } from "./validation.mjs";

async function identical(bucket, key, expected, digest, cap) {
  const actual = await readBounded(await bucket.get(key), cap, key);
  if (actual.byteLength !== expected.byteLength || await sha256Hex(actual) !== digest) return false;
  return typeof crypto.subtle.timingSafeEqual === "function" ? crypto.subtle.timingSafeEqual(actual, expected) : actual.every((value, index) => value === expected[index]);
}

async function createOrVerify(bucket, key, bytes, digest, cap) {
  const result = await bucket.put(key, bytes, { onlyIf: { etagDoesNotMatch: "*" } });
  if (!result && !(await identical(bucket, key, bytes, digest, cap))) throw new Error(`stored-byte conflict at ${key}`);
  if (!(await identical(bucket, key, bytes, digest, cap))) throw new Error(`stored-byte readback failed at ${key}`);
}

let publishing = false;

export async function publishArtifactSet(bucket, publication, { memberLimit = MEMBER_LIMIT } = {}) {
  if (publishing) throw new Error("publisher busy");
  publishing = true;
  try {
    const { descriptor, descriptorBytes, descriptorSha256, members } = publication;
    const expectedMembers = validateDescriptor(descriptor, descriptorBytes, memberLimit);
    const tuple = tupleFromDescriptor(descriptor);
    if (descriptorBytes.byteLength > DESCRIPTOR_LIMIT || await sha256Hex(descriptorBytes) !== descriptorSha256) throw new Error("descriptor pin mismatch");
    for (const kind of KINDS) {
      const supplied = members[kind];
      const expected = expectedMembers[kind];
      if (!supplied || supplied.digest !== expected.digest || supplied.size !== expected.size || supplied.bytes.byteLength !== expected.size || await sha256Hex(supplied.bytes) !== expected.digest) {
        throw new Error(`${kind} bytes do not match descriptor`);
      }
      await createOrVerify(bucket, objectKey(tuple, kind, expected.digest), supplied.bytes, expected.digest, memberLimit);
    }
    // The descriptor is the sole commit marker and is intentionally written last.
    await createOrVerify(bucket, descriptorKey(tuple), descriptorBytes, descriptorSha256, DESCRIPTOR_LIMIT);
    return {
      schema: 1,
      bundle_id: tuple[0], derivation_id: tuple[1], artifact_set_id: tuple[2],
      descriptor_sha256: descriptorSha256,
      members: Object.fromEntries(KINDS.map((kind) => [kind, { sha256: expectedMembers[kind].digest, bytes: expectedMembers[kind].size }])),
    };
  } finally {
    publishing = false;
  }
}
