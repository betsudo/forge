// Retrieval-only compatibility check. Never imports contract code or generates proofs/keys.
// node check-node-retrieval.mjs MODULE BUNDLE CIRCUIT MANIFEST_SHA RUNTIME EMPTY_ERROR SCRATCH
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {constants} from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';

const [entry, input, circuit, pin, runtime, emptyError, scratch] = process.argv.slice(2);
assert.ok(entry && input && circuit && pin && runtime && emptyError && scratch);
assert.match(circuit, /^[A-Za-z0-9_$]+$/);
assert.match(pin, /^[a-f0-9]{64}$/);
const {NodeZkConfigProvider, nodeZkConfigRegistry} = await import(pathToFileURL(path.resolve(entry)));
const hash = data => createHash('sha256').update(data).digest('hex');
const names = ['compiler/contract-manifest.json', 'compiler/contract-info.json',
  `zkir/${circuit}.bzkir`, `keys/${circuit}.prover`, `keys/${circuit}.verifier`];
const read = async name => {
  const file = path.join(input, name), limit = 32 * 1024 ** 2;
  assert.ok(Number.isInteger(constants.O_NOFOLLOW), 'fixture reads require no-follow support');
  const handle = await fs.open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const before = await handle.stat({bigint:true});
    assert.ok(before.isFile() && before.size <= BigInt(limit), 'bounded regular fixture required');
    const chunks = []; let size = 0;
    for (;;) {
      const buffer = Buffer.alloc(Math.min(65536, limit + 1 - size));
      const {bytesRead} = await handle.read(buffer, 0, buffer.length, null);
      if (!bytesRead) break;
      size += bytesRead;
      assert.ok(size <= limit, 'fixture grew beyond read bound');
      chunks.push(buffer.subarray(0, bytesRead));
    }
    const after = await handle.stat({bigint:true}), named = await fs.lstat(file, {bigint:true});
    assert.ok(named.isFile() && !named.isSymbolicLink(), 'fixture path replaced');
    for (const key of ['dev', 'ino', 'size', 'mtimeNs', 'ctimeNs']) {
      assert.equal(after[key], before[key], 'fixture changed while reading');
      assert.equal(named[key], before[key], 'fixture path changed while reading');
    }
    assert.equal(BigInt(size), before.size, 'fixture length changed');
    return Buffer.concat(chunks);
  } finally { await handle.close(); }
};
const originals = new Map(await Promise.all(names.map(async name => [name, await read(name)])));
assert.equal(hash(originals.get(names[0])), pin, 'independently pinned original compiler manifest');
const work = await fs.mkdtemp(path.join(path.resolve(scratch), 'retrieval-'));
const controls = [], artifacts = [];
const refuse = async (label, operation, predicate = () => true) => {
  await assert.rejects(operation, error => error instanceof Error && predicate(error));
  controls.push(label);
};
try {
  const bundle = path.join(work, 'bundle'), empty = path.join(work, 'empty');
  await fs.mkdir(empty);
  for (const [name, bytes] of originals) {
    const file = path.join(bundle, name);
    await fs.mkdir(path.dirname(file), {recursive:true});
    await fs.writeFile(file, bytes, {flag:'wx', mode:0o600});
  }
  const provider = () => new NodeZkConfigProvider(bundle, {expectedManifestHash:pin});
  assert.equal(await provider().getArtifactRuntimeVersion(), runtime);
  for (const [method, relative] of [['getZKIR', names[2]], ['getProverKey', names[3]], ['getVerifierKey', names[4]]]) {
    const bytes = Buffer.from(await provider()[method](circuit));
    assert.deepEqual(bytes, originals.get(relative));
    artifacts.push({method, path:relative, bytes:bytes.length, sha256:hash(bytes)});
  }
  await refuse('wrong-manifest-pin', () => new NodeZkConfigProvider(bundle,
    {expectedManifestHash:'0'.repeat(64)}).getProverKey(circuit));
  await refuse('unsafe-circuit-name', () => provider().getProverKey('../outside'));
  await refuse('empty-registry-error', () => nodeZkConfigRegistry(empty), error => error.name === emptyError);
  const prover = path.join(bundle, names[3]), corrupted = Buffer.from(originals.get(names[3]));
  corrupted[0] ^= 1;
  await fs.writeFile(prover, corrupted);
  await refuse('corrupt-prover', () => provider().getProverKey(circuit));
  await fs.unlink(prover);
  await refuse('missing-artifact', () => provider().getProverKey(circuit), error => error.code === 'ENOENT');
  await fs.writeFile(prover, originals.get(names[3]), {flag:'wx', mode:0o600});
  await fs.unlink(path.join(bundle, names[0]));
  await refuse('missing-pinned-manifest', () => provider().getProverKey(circuit));
  await refuse('bare-keys-refused', () => new NodeZkConfigProvider(bundle).getProverKey(circuit));
  for (const [name, bytes] of originals) assert.deepEqual(await read(name), bytes, 'original fixture remains unchanged');
  console.log(JSON.stringify({schema:1, manifest_sha256:pin, artifact_runtime:runtime, artifacts, controls,
    empty_registry_error:emptyError, proof_or_generation_calls:0,
    scope:'Original compiler-manifest-bound artifact retrieval only; no contract execution, proof, generation, transport or whole-SDK compatibility claim'}));
} finally {
  await fs.rm(work, {recursive:true}); // Only this test-created directory.
}
