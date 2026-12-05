import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  normalizeKeyboardAccelerator,
  normalizeBindingCode,
  findBindingConflict,
} = require('../dist/electron/shared/utils/inputValidation.js');

const sampleBindings = [
  { id: 'kb-1', action: 'capture_full', type: 'keyboard', code: 'F8' },
  { id: 'kb-2', action: 'capture_region', type: 'keyboard', code: 'Shift+F8' },
  { id: 'ms-1', action: 'capture_full', type: 'mouse', code: 'M4' },
  { id: 'ms-2', action: 'capture_region', type: 'mouse', code: 'M5' },
];

test('normalizes keyboard accelerators consistently', () => {
  assert.equal(normalizeKeyboardAccelerator('ctrl + shift + f8'), 'Control+Shift+F8');
  assert.equal(normalizeKeyboardAccelerator('f9'), 'F9');
  assert.equal(normalizeKeyboardAccelerator('alt+a'), 'Alt+A');
});

test('normalizes mouse codes to uppercase', () => {
  assert.equal(normalizeBindingCode('mouse', ' m4 '), 'M4');
  assert.equal(normalizeBindingCode('mouse', 'wheel_up'), 'WHEEL_UP');
});

test('detects keyboard conflicts across actions regardless of casing/spacing', () => {
  const conflict = findBindingConflict(sampleBindings, 'keyboard', 'shift + f8');
  assert.ok(conflict);
  assert.equal(conflict.id, 'kb-2');
  assert.equal(conflict.action, 'capture_region');
});

test('detects mouse button conflicts and allows replacing the same binding id', () => {
  const conflict = findBindingConflict(sampleBindings, 'mouse', 'm4');
  assert.ok(conflict);
  assert.equal(conflict.id, 'ms-1');

  const noConflictWhenReplacingSelf = findBindingConflict(sampleBindings, 'mouse', 'M4', 'ms-1');
  assert.equal(noConflictWhenReplacingSelf, undefined);
});

test('allows same action to have both keyboard and mouse bindings without false conflict', () => {
  const noConflict = findBindingConflict(sampleBindings, 'mouse', 'M3');
  assert.equal(noConflict, undefined);
});
