import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const policy = JSON.parse(readFileSync('.pi/factory.json'));
assert.equal(policy.mode, 'local');
assert.equal(policy.supervision, false);
assert.equal(policy.remoteMutations, false);
assert.equal(policy.maxWriters, 1);
assert.equal(policy.maxBackendWorkers, 1);
const settings = JSON.parse(readFileSync('.pi/settings.json'));
assert.deepEqual(settings.packages, []);
console.log('Local factory policy: OK (single writer; supervision disabled)');
for (const role of ['product-manager', 'developer', 'reviewer', 'cloudflare', 'designer']) {
  assert.match(readFileSync(`.pi/agents/${role}.agent.md`, 'utf8'), /^# /);
}
assert.match(readFileSync('.pi/skills/cloudflare/SKILL.md', 'utf8'), /^---\nname: cloudflare\n/);
