import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  calculatePhysicalDisplaySize,
  normalizeSelectionRect,
  isValidSelectionRect,
  computePhysicalCropRect,
  computeResizeTarget,
} = require('../dist/electron/shared/utils/captureMath.js');

test('calculates physical display size across Windows DPI scaling factors', () => {
  // User's actual monitor: 1536x864 @ 125% = 1920x1080
  assert.deepEqual(calculatePhysicalDisplaySize(1536, 864, 1.25), {
    width: 1920,
    height: 1080,
  });
  // 4K @ 150% scaling (2560x1440 DIP -> 3840x2160 physical)
  assert.deepEqual(calculatePhysicalDisplaySize(2560, 1440, 1.5), {
    width: 3840,
    height: 2160,
  });
  // 100% scaling
  assert.deepEqual(calculatePhysicalDisplaySize(1920, 1080, 1), {
    width: 1920,
    height: 1080,
  });
});

test('normalizes drag rectangle regardless of drag direction', () => {
  assert.deepEqual(normalizeSelectionRect(500, 400, 100, 150), {
    x: 100,
    y: 150,
    width: 400,
    height: 250,
  });
});

test('validates minimum selection size to reject accidental micro-clicks', () => {
  assert.equal(isValidSelectionRect({ x: 10, y: 10, width: 19, height: 100 }), false);
  assert.equal(isValidSelectionRect({ x: 10, y: 10, width: 20, height: 20 }), true);
});

test('maps display-local DIP selection to exact physical pixels at 125% and 150% scaling', () => {
  const crop125 = computePhysicalCropRect(
    { x: 100, y: 80, width: 400, height: 200 },
    { width: 1536, height: 864 },
    { width: 1920, height: 1080 }
  );
  assert.deepEqual(crop125, { x: 125, y: 100, width: 500, height: 250 });

  const crop150 = computePhysicalCropRect(
    { x: 200, y: 100, width: 600, height: 300 },
    { width: 1280, height: 720 },
    { width: 1920, height: 1080 }
  );
  assert.deepEqual(crop150, { x: 300, y: 150, width: 900, height: 450 });
});

test('clamps out-of-bounds crop rectangles safely within captured image bounds', () => {
  const clamped = computePhysicalCropRect(
    { x: 1400, y: 800, width: 300, height: 200 },
    { width: 1536, height: 864 },
    { width: 1920, height: 1080 }
  );
  assert.equal(clamped.x + clamped.width <= 1920, true);
  assert.equal(clamped.y + clamped.height <= 1080, true);
  assert.equal(clamped.width > 0 && clamped.height > 0, true);
});

test('preserves aspect ratio when downscaling oversized screenshots and skips small regions', () => {
  assert.equal(computeResizeTarget(1920, 1080, '1920'), null);
  assert.equal(computeResizeTarget(600, 320, '1920'), null);
  assert.equal(computeResizeTarget(3840, 2160, 'original'), null);
  assert.deepEqual(computeResizeTarget(3840, 2160, '1920'), {
    width: 1920,
    height: 1080,
  });
});
