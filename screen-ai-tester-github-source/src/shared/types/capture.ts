export type CaptureMode = 'fullscreen' | 'region';

export type MonitorSelectionTarget = 'cursor' | 'primary' | string;

export type ImageFormat = 'jpeg' | 'png';

export type MaxResolutionPreset = 'original' | '2560' | '1920' | '1600';

export interface ScreenshotSettings {
  monitorSelection: MonitorSelectionTarget;
  imageFormat: ImageFormat;
  imageQuality: number; // 70 - 100 (for JPEG)
  maxResolution: MaxResolutionPreset;
}

export interface DipRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PixelRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface RegionSelectionConfirmPayload {
  displayId: number;
  rect: DipRect;
}

export interface CaptureResultMetadata {
  id: string;
  mode: CaptureMode;
  displayId: number;
  displayLabel: string;
  scaleFactor: number;
  originalWidth: number;
  originalHeight: number;
  width: number;
  height: number;
  format: ImageFormat;
  mimeType: string;
  sizeBytes: number;
  durationMs: number;
  timestamp: number;
}

export interface CaptureResult {
  ok: true;
  metadata: CaptureResultMetadata;
  /** Base64 data URL (RAM-only preview for UI; never saved to disk) */
  dataUrl: string;
  /** Raw base64 payload (used by Phase 4 Gemini API) */
  base64: string;
}

export interface CaptureFailure {
  ok: false;
  cancelled?: boolean;
  code:
    | 'CANCELLED'
    | 'MONITOR_NOT_FOUND'
    | 'INVALID_SELECTION'
    | 'IMAGE_TOO_SMALL'
    | 'CAPTURE_FAILED'
    | 'BUSY';
  error: string;
}

export type CaptureOutcome = CaptureResult | CaptureFailure;
