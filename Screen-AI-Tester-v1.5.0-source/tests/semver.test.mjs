import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  parseSemver,
  isNewerVersion,
  normalizeVersionTag,
} = require('../dist/electron/shared/utils/semver.js');

test('parses valid semver strings with or without v prefix', () => {
  assert.deepEqual(parseSemver('v1.2.3'), { major: 1, minor: 2, patch: 3 });
  assert.deepEqual(parseSemver('1.10.0'), { major: 1, minor: 10, patch: 0 });
  assert.deepEqual(parseSemver('V2.0.1-beta.1'), { major: 2, minor: 0, patch: 1 });
  assert.equal(parseSemver('invalid-tag'), null);
  assert.equal(parseSemver(''), null);
});

test('compares semver versions accurately for update detection', () => {
  assert.equal(isNewerVersion('v1.1.0', '1.0.0'), true);
  assert.equal(isNewerVersion('v1.10.0', '1.2.0'), true);
  assert.equal(isNewerVersion('v2.0.0', '1.9.9'), true);
  assert.equal(isNewerVersion('1.1.1', '1.1.0'), true);

  assert.equal(isNewerVersion('v1.1.0', '1.1.0'), false);
  assert.equal(isNewerVersion('1.0.0', '1.1.0'), false);
  assert.equal(isNewerVersion('v1.2.0', '1.10.0'), false);
  assert.equal(isNewerVersion('invalid', '1.0.0'), false);
  assert.equal(isNewerVersion('1.1.0', 'invalid'), false);
});

test('normalizes GitHub release version tags cleanly', () => {
  assert.equal(normalizeVersionTag('v1.1.0'), '1.1.0');
  assert.equal(normalizeVersionTag('  V2.3.4-rc.1  '), '2.3.4');
  assert.equal(normalizeVersionTag('1.0.0'), '1.0.0');
});
