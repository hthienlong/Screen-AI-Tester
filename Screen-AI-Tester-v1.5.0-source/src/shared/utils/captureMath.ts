import type { DipRect, MaxResolutionPreset, PixelRect } from '../types/capture';

export const MIN_SELECTION_DIP_SIZE = 20;

export function calculatePhysicalDisplaySize(
  dipWidth: number,
  dipHeight: number,
  scaleFactor: number
): { width: number; height: number } {
  const safeScale = Number.isFinite(scaleFactor) && scaleFactor > 0 ? scaleFactor : 1;
  return {
    width: Math.max(1, Math.round(dipWidth * safeScale)),
    height: Math.max(1, Math.round(dipHeight * safeScale)),
  };
}

export function normalizeSelectionRect(
  startX: number,
  startY: number,
  endX: number,
  endY: number
): DipRect {
  const x = Math.min(startX, endX);
  const y = Math.min(startY, endY);
  const width = Math.abs(endX - startX);
  const height = Math.abs(endY - startY);
  return { x, y, width, height };
}

export function isValidSelectionRect(rect: DipRect, minSize = MIN_SELECTION_DIP_SIZE): boolean {
  return (
    Number.isFinite(rect.x) &&
    Number.isFinite(rect.y) &&
    Number.isFinite(rect.width) &&
    Number.isFinite(rect.height) &&
    rect.width >= minSize &&
    rect.height >= minSize
  );
}

/**
 * Converts a display-local DIP selection rect into exact clamped physical pixel coordinates
 * based on the actual captured bitmap size vs display DIP size (immune to mixed-DPI rounding drift).
 */
export function computePhysicalCropRect(
  localDipRect: DipRect,
  displayDipSize: { width: number; height: number },
  capturedImageSize: { width: number; height: number }
): PixelRect {
  const ratioX = capturedImageSize.width / Math.max(1, displayDipSize.width);
  const ratioY = capturedImageSize.height / Math.max(1, displayDipSize.height);

  const rawX = Math.floor(localDipRect.x * ratioX);
  const rawY = Math.floor(localDipRect.y * ratioY);
  const rawW = Math.ceil(localDipRect.width * ratioX);
  const rawH = Math.ceil(localDipRect.height * ratioY);

  const clampedX = Math.max(0, Math.min(rawX, capturedImageSize.width - 1));
  const clampedY = Math.max(0, Math.min(rawY, capturedImageSize.height - 1));
  const maxAvailableW = capturedImageSize.width - clampedX;
  const maxAvailableH = capturedImageSize.height - clampedY;

  return {
    x: clampedX,
    y: clampedY,
    width: Math.max(1, Math.min(rawW, maxAvailableW)),
    height: Math.max(1, Math.min(rawH, maxAvailableH)),
  };
}

/**
 * Computes aspect-ratio-preserving target dimensions when downscaling large screenshots.
 * Returns null if no resize is needed.
 */
export function computeResizeTarget(
  width: number,
  height: number,
  preset: MaxResolutionPreset | string
): { width: number; height: number } | null {
  if (preset === 'original') return null;

  const maxEdge = Number.parseInt(preset, 10);
  if (!Number.isFinite(maxEdge) || maxEdge <= 0) return null;

  const longest = Math.max(width, height);
  if (longest <= maxEdge) return null;

  const scale = maxEdge / longest;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}
