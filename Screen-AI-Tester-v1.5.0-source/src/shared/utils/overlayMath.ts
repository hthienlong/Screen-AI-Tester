import type { OverlaySettings, WorkAreaRect } from '../types/overlay';

export const OVERLAY_MARGIN_PX = 16;
export const OVERLAY_MIN_WIDTH = 180;
export const OVERLAY_MAX_WIDTH = 680;
export const OVERLAY_MIN_HEIGHT = 56;
export const OVERLAY_MAX_HEIGHT = 680;

export function clampOverlaySize(width: number, height: number): { width: number; height: number } {
  return {
    width: Math.max(OVERLAY_MIN_WIDTH, Math.min(OVERLAY_MAX_WIDTH, Math.round(width))),
    height: Math.max(OVERLAY_MIN_HEIGHT, Math.min(OVERLAY_MAX_HEIGHT, Math.round(height))),
  };
}

/**
 * Computes exact DIP window bounds for the Floating Overlay clamped inside the active display's workArea.
 */
export function computeOverlayBounds(
  settings: Pick<OverlaySettings, 'position' | 'customX' | 'customY' | 'width' | 'height'>,
  workArea: WorkAreaRect,
  margin = OVERLAY_MARGIN_PX
): { x: number; y: number; width: number; height: number } {
  const clampedSize = clampOverlaySize(settings.width, settings.height);
  const width = Math.min(clampedSize.width, Math.max(OVERLAY_MIN_WIDTH, workArea.width - margin * 2));
  const height = Math.min(
    clampedSize.height,
    Math.max(OVERLAY_MIN_HEIGHT, workArea.height - margin * 2)
  );

  let x = workArea.x + workArea.width - width - margin;
  let y = workArea.y + margin;

  switch (settings.position) {
    case 'top-left':
      x = workArea.x + margin;
      y = workArea.y + margin;
      break;
    case 'top-right':
      x = workArea.x + workArea.width - width - margin;
      y = workArea.y + margin;
      break;
    case 'bottom-left':
      x = workArea.x + margin;
      y = workArea.y + workArea.height - height - margin;
      break;
    case 'bottom-right':
      x = workArea.x + workArea.width - width - margin;
      y = workArea.y + workArea.height - height - margin;
      break;
    case 'custom':
      if (typeof settings.customX === 'number' && typeof settings.customY === 'number') {
        x = settings.customX;
        y = settings.customY;
      }
      break;
  }

  // Clamp strictly within workArea so the overlay can never get lost off-screen
  const minX = workArea.x;
  const maxX = Math.max(minX, workArea.x + workArea.width - width);
  const minY = workArea.y;
  const maxY = Math.max(minY, workArea.y + workArea.height - height);

  return {
    x: Math.round(Math.max(minX, Math.min(x, maxX))),
    y: Math.round(Math.max(minY, Math.min(y, maxY))),
    width: Math.round(width),
    height: Math.round(height),
  };
}
