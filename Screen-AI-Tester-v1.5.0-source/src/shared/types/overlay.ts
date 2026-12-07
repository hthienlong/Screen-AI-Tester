import type { AiRequestSnapshot } from './ai';
import type { ThemeMode } from './app';

export type OverlayPositionPreset =
  | 'top-left'
  | 'top-right'
  | 'bottom-left'
  | 'bottom-right'
  | 'custom';

export interface OverlaySettings {
  showOverlay: boolean;
  windowsNotificationEnabled: boolean;
  windowsNotificationSilent: boolean;
  minimalMode: boolean;
  hideWhileLoading: boolean;
  dismissOnRightClick: boolean;
  position: OverlayPositionPreset;
  customX: number | null;
  customY: number | null;
  width: number;
  height: number;
  opacity: number; // 0.15 - 1.0
  autoDismissEnabled: boolean;
  autoDismissSeconds: number; // 2 - 60
  showExplanation: boolean;
  showConfidence: boolean;
}

export interface OverlayStatePayload {
  visible: boolean;
  pinned: boolean;
  theme: ThemeMode;
  settings: OverlaySettings;
  snapshot: AiRequestSnapshot;
  /** Remaining auto-dismiss milliseconds (null when timer is not active) */
  remainingMs: number | null;
  totalAutoDismissMs: number | null;
}

export interface WorkAreaRect {
  x: number;
  y: number;
  width: number;
  height: number;
}
