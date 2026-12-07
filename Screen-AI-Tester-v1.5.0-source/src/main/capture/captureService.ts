import { desktopCapturer, screen, type Display, type NativeImage } from 'electron';
import crypto from 'node:crypto';
import type { DisplayInfo } from '../../shared/types/app';
import type {
  CaptureMode,
  CaptureOutcome,
  CaptureResult,
  ScreenshotSettings,
} from '../../shared/types/capture';
import {
  calculatePhysicalDisplaySize,
  computePhysicalCropRect,
  computeResizeTarget,
  isValidSelectionRect,
} from '../../shared/utils/captureMath';
import { SettingsStore } from '../settings/settingsStore';
import { SelectionOverlayManager } from '../windows/selectionOverlay';

export interface CaptureEncodeOverride {
  maxEdgePx?: number;
  jpegQuality?: number;
}

export interface CaptureServiceHooks {
  /** Called right before desktopCapturer captures the screen (used in Phase 5 to hide floating overlay) */
  onBeforeDesktopCapture?: () => Promise<void>;
  onCaptureCompleted?: (outcome: CaptureOutcome) => void;
}

export class CaptureService {
  private readonly selectionOverlay = new SelectionOverlayManager();
  private busy = false;
  private lastCapture: CaptureResult | null = null;

  constructor(
    private readonly settingsStore: SettingsStore,
    private readonly hooks: CaptureServiceHooks = {}
  ) {}

  public getConnectedDisplays(): DisplayInfo[] {
    const primaryId = screen.getPrimaryDisplay().id;
    return screen.getAllDisplays().map((display, index) => ({
      id: display.id,
      label: display.label || `Màn hình ${index + 1}`,
      width: display.size.width,
      height: display.size.height,
      scaleFactor: display.scaleFactor,
      isPrimary: display.id === primaryId,
    }));
  }

  public getSettings(): ScreenshotSettings {
    return this.settingsStore.getScreenshotSettings();
  }

  public updateSettings(patch: Partial<ScreenshotSettings>): ScreenshotSettings {
    return this.settingsStore.updateScreenshotSettings(patch);
  }

  public getLastCapture(): CaptureResult | null {
    return this.lastCapture;
  }

  public clearLastCapture(): void {
    this.lastCapture = null;
  }

  public isSelectionActive(): boolean {
    return this.selectionOverlay.isActive();
  }

  public async cancelActiveSelection(): Promise<void> {
    if (this.selectionOverlay.isActive()) {
      await this.selectionOverlay.cancel();
    }
  }

  public async captureFullScreen(override?: CaptureEncodeOverride): Promise<CaptureOutcome> {
    if (this.busy) {
      return {
        ok: false,
        code: 'BUSY',
        error: 'Hệ thống đang thực hiện một thao tác chụp màn hình khác.',
      };
    }

    this.busy = true;
    const startedAt = Date.now();

    try {
      const settings = this.settingsStore.getScreenshotSettings();
      const targetDisplay = this.resolveTargetDisplay(settings);

      if (!targetDisplay) {
        const failure: CaptureOutcome = {
          ok: false,
          code: 'MONITOR_NOT_FOUND',
          error:
            'Không tìm thấy màn hình đã chọn (có thể màn hình phụ đã bị rút). Hãy chọn lại màn hình trong Cài đặt Chụp màn hình.',
        };
        this.hooks.onCaptureCompleted?.(failure);
        return failure;
      }

      if (this.hooks.onBeforeDesktopCapture) {
        await this.hooks.onBeforeDesktopCapture();
      }

      const rawImage = await this.captureDisplayImage(targetDisplay);
      if (!rawImage || rawImage.isEmpty()) {
        const failure: CaptureOutcome = {
          ok: false,
          code: 'CAPTURE_FAILED',
          error: 'Không thể chụp hình ảnh từ màn hình Windows. Vui lòng thử lại.',
        };
        this.hooks.onCaptureCompleted?.(failure);
        return failure;
      }

      const result = this.encodeAndPackage(
        rawImage,
        'fullscreen',
        targetDisplay,
        settings,
        startedAt,
        override
      );
      this.lastCapture = result;
      this.hooks.onCaptureCompleted?.(result);
      return result;
    } catch (err) {
      const failure: CaptureOutcome = {
        ok: false,
        code: 'CAPTURE_FAILED',
        error:
          err instanceof Error
            ? `Lỗi chụp toàn màn hình: ${err.message}`
            : 'Lỗi không xác định khi chụp toàn màn hình.',
      };
      this.hooks.onCaptureCompleted?.(failure);
      return failure;
    } finally {
      this.busy = false;
    }
  }

  public async captureRegion(override?: CaptureEncodeOverride): Promise<CaptureOutcome> {
    if (this.busy) {
      return {
        ok: false,
        code: 'BUSY',
        error: 'Hệ thống đang trong phiên chụp màn hình.',
      };
    }

    this.busy = true;
    try {
      const selectionResult = await this.selectionOverlay.openSelection();
      if (!selectionResult.confirmed) {
        const cancelled: CaptureOutcome = {
          ok: false,
          cancelled: true,
          code: 'CANCELLED',
          error: 'Đã huỷ chọn vùng chụp.',
        };
        this.hooks.onCaptureCompleted?.(cancelled);
        return cancelled;
      }

      const startedAt = Date.now();
      const { displayId, rect } = selectionResult.payload;

      if (!isValidSelectionRect(rect)) {
        const tooSmall: CaptureOutcome = {
          ok: false,
          code: 'IMAGE_TOO_SMALL',
          error: 'Vùng chọn quá nhỏ (tối thiểu 20×20 px). Vui lòng kéo chọn vùng lớn hơn.',
        };
        this.hooks.onCaptureCompleted?.(tooSmall);
        return tooSmall;
      }

      const targetDisplay = screen.getAllDisplays().find((d) => d.id === displayId);
      if (!targetDisplay) {
        const notFound: CaptureOutcome = {
          ok: false,
          code: 'MONITOR_NOT_FOUND',
          error: 'Không tìm thấy màn hình tương ứng với vùng đã chọn.',
        };
        this.hooks.onCaptureCompleted?.(notFound);
        return notFound;
      }

      if (this.hooks.onBeforeDesktopCapture) {
        await this.hooks.onBeforeDesktopCapture();
      }

      const fullDisplayImage = await this.captureDisplayImage(targetDisplay);
      if (!fullDisplayImage || fullDisplayImage.isEmpty()) {
        const failure: CaptureOutcome = {
          ok: false,
          code: 'CAPTURE_FAILED',
          error: 'Không thể chụp khung hình của màn hình chứa vùng chọn.',
        };
        this.hooks.onCaptureCompleted?.(failure);
        return failure;
      }

      const fullSize = fullDisplayImage.getSize();
      const cropRect = computePhysicalCropRect(rect, targetDisplay.size, fullSize);
      const croppedImage = fullDisplayImage.crop(cropRect);

      if (croppedImage.isEmpty()) {
        const invalid: CaptureOutcome = {
          ok: false,
          code: 'INVALID_SELECTION',
          error: 'Không thể cắt vùng ảnh đã chọn. Vui lòng thử lại.',
        };
        this.hooks.onCaptureCompleted?.(invalid);
        return invalid;
      }

      const settings = this.settingsStore.getScreenshotSettings();
      const result = this.encodeAndPackage(
        croppedImage,
        'region',
        targetDisplay,
        settings,
        startedAt,
        override
      );
      this.lastCapture = result;
      this.hooks.onCaptureCompleted?.(result);
      return result;
    } catch (err) {
      const failure: CaptureOutcome = {
        ok: false,
        code: 'CAPTURE_FAILED',
        error:
          err instanceof Error
            ? `Lỗi chụp vùng chọn: ${err.message}`
            : 'Lỗi không xác định khi chụp vùng chọn.',
      };
      this.hooks.onCaptureCompleted?.(failure);
      return failure;
    } finally {
      this.busy = false;
    }
  }

  private resolveTargetDisplay(settings: ScreenshotSettings): Display | null {
    const displays = screen.getAllDisplays();
    if (displays.length === 0) return null;

    if (settings.monitorSelection === 'cursor') {
      return screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    }

    if (settings.monitorSelection === 'primary') {
      return screen.getPrimaryDisplay();
    }

    const numericId = Number(settings.monitorSelection);
    return displays.find((d) => d.id === numericId) ?? null;
  }

  private async captureDisplayImage(display: Display): Promise<NativeImage | null> {
    const physicalSize = calculatePhysicalDisplaySize(
      display.size.width,
      display.size.height,
      display.scaleFactor
    );

    const sources = await desktopCapturer.getSources({
      types: ['screen'],
      thumbnailSize: physicalSize,
      fetchWindowIcons: false,
    });

    if (sources.length === 0) {
      return null;
    }

    const targetIdStr = String(display.id);
    const exactMatch = sources.find((src) => src.display_id === targetIdStr);
    if (exactMatch) {
      return exactMatch.thumbnail;
    }

    // Fallback when OS/driver omits display_id on single-display systems
    if (sources.length === 1) {
      return sources[0].thumbnail;
    }

    const displays = screen.getAllDisplays();
    const displayIndex = displays.findIndex((d) => d.id === display.id);
    if (displayIndex >= 0 && displayIndex < sources.length) {
      return sources[displayIndex].thumbnail;
    }

    return sources[0].thumbnail;
  }

  private encodeAndPackage(
    image: NativeImage,
    mode: CaptureMode,
    display: Display,
    settings: ScreenshotSettings,
    startedAt: number,
    override?: CaptureEncodeOverride
  ): CaptureResult {
    const origSize = image.getSize();

    // Respect user's maxResolution preset, optionally tightening for Fast/Deep AI latency optimization
    let effectivePreset: string = settings.maxResolution;
    if (override?.maxEdgePx && settings.imageFormat === 'jpeg') {
      const configuredEdge =
        settings.maxResolution === 'original'
          ? Number.POSITIVE_INFINITY
          : Number.parseInt(settings.maxResolution, 10);
      if (Number.isFinite(override.maxEdgePx) && override.maxEdgePx < configuredEdge) {
        effectivePreset = String(override.maxEdgePx);
      }
    }

    const resizeTarget = computeResizeTarget(origSize.width, origSize.height, effectivePreset);

    const finalImage = resizeTarget
      ? image.resize({
          width: resizeTarget.width,
          height: resizeTarget.height,
          quality: 'best',
        })
      : image;

    const finalSize = finalImage.getSize();
    const effectiveQuality =
      override?.jpegQuality && settings.imageFormat === 'jpeg'
        ? Math.min(settings.imageQuality, override.jpegQuality)
        : settings.imageQuality;
    const buffer =
      settings.imageFormat === 'png'
        ? finalImage.toPNG()
        : finalImage.toJPEG(effectiveQuality);

    const mimeType = settings.imageFormat === 'png' ? 'image/png' : 'image/jpeg';
    const base64 = buffer.toString('base64');
    const displays = screen.getAllDisplays();
    const idx = Math.max(0, displays.findIndex((d) => d.id === display.id));

    return {
      ok: true,
      metadata: {
        id: crypto.randomUUID().slice(0, 12),
        mode,
        displayId: display.id,
        displayLabel: display.label || `Màn hình ${idx + 1}`,
        scaleFactor: display.scaleFactor,
        originalWidth: origSize.width,
        originalHeight: origSize.height,
        width: finalSize.width,
        height: finalSize.height,
        format: settings.imageFormat,
        mimeType,
        sizeBytes: buffer.byteLength,
        durationMs: Math.max(1, Date.now() - startedAt),
        timestamp: Date.now(),
      },
      dataUrl: `data:${mimeType};base64,${base64}`,
      base64,
    };
  }

  public dispose(): void {
    this.selectionOverlay.dispose();
  }
}
