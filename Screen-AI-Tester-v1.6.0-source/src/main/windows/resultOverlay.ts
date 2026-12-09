import { BrowserWindow, screen } from 'electron';
import path from 'node:path';
import { IPC_CHANNELS } from '../../shared/constants/ipcChannels';
import type { AiRequestSnapshot } from '../../shared/types/ai';
import type { ThemeMode } from '../../shared/types/app';
import type { OverlaySettings, OverlayStatePayload } from '../../shared/types/overlay';
import {
  OVERLAY_MAX_HEIGHT,
  OVERLAY_MAX_WIDTH,
  OVERLAY_MIN_HEIGHT,
  OVERLAY_MIN_WIDTH,
  computeOverlayBounds,
} from '../../shared/utils/overlayMath';
import { SettingsStore } from '../settings/settingsStore';
import { NotificationService } from '../notifications/notificationService';

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class ResultOverlayManager {
  private window: BrowserWindow | null = null;
  private visible = false;
  private pinned = false;
  private isLoaded = false;
  private applyingProgrammaticBounds = false;
  private boundsSaveTimer: NodeJS.Timeout | null = null;

  private dismissInterval: NodeJS.Timeout | null = null;
  private dismissDeadlineMs: number | null = null;
  private totalAutoDismissMs: number | null = null;

  private snapshot: AiRequestSnapshot = {
    requestId: 0,
    state: 'idle',
    stageText: 'Sẵn sàng chụp và phân tích câu hỏi.',
    canRetry: false,
  };

  constructor(
    private readonly settingsStore: SettingsStore,
    private readonly onSettingsPersisted?: (settings: OverlaySettings) => void,
    private readonly notificationService?: NotificationService
  ) {}

  public warmUp(): void {
    this.ensureWindow();
  }

  public isVisible(): boolean {
    return this.visible;
  }

  public getStatePayload(): OverlayStatePayload {
    const remainingMs =
      this.dismissDeadlineMs !== null
        ? Math.max(0, this.dismissDeadlineMs - Date.now())
        : null;

    return {
      visible: this.visible,
      pinned: this.pinned,
      theme: this.settingsStore.getAll().theme,
      settings: this.settingsStore.getOverlaySettings(),
      snapshot: { ...this.snapshot },
      remainingMs,
      totalAutoDismissMs: this.totalAutoDismissMs,
    };
  }

  public updateTheme(_theme: ThemeMode): void {
    this.pushState();
  }

  public applySettings(patch: Partial<OverlaySettings>): OverlaySettings {
    const prev = this.settingsStore.getOverlaySettings();
    const enrichedPatch: Partial<OverlaySettings> = { ...patch };

    // Auto-adjust sensible compact/full default size when user toggles Minimal Mode
    if (typeof patch.minimalMode === 'boolean' && patch.minimalMode !== prev.minimalMode) {
      if (patch.minimalMode) {
        enrichedPatch.width = patch.width ?? 240;
        enrichedPatch.height = patch.height ?? 76;
      } else {
        enrichedPatch.width = patch.width ?? 380;
        enrichedPatch.height = patch.height ?? 320;
      }
    }

    const updated = this.settingsStore.updateOverlaySettings(enrichedPatch);
    this.syncWindowAppearance(updated);

    // If auto-dismiss was disabled while counting down, stop timer; if changed while visible on success, refresh timer
    if (!updated.autoDismissEnabled) {
      this.clearAutoDismissTimer();
    } else if (this.visible && this.snapshot.state === 'success' && !this.pinned) {
      this.startAutoDismissTimer(updated.autoDismissSeconds * 1000);
    }

    this.pushState();
    return updated;
  }

  public resetSettings(): OverlaySettings {
    const defaults = this.settingsStore.resetOverlaySettings();
    this.syncWindowAppearance(defaults);
    this.pushState();
    return defaults;
  }

  /**
   * Called automatically whenever RequestManager updates state.
   */
  public handleRequestUpdate(snapshot: AiRequestSnapshot): void {
    this.snapshot = { ...snapshot };

    if (snapshot.state === 'capturing') {
      // Do NOT show floating overlay while user is selecting a region or taking screenshot!
      this.clearAutoDismissTimer();
      if (snapshot.captureMode === 'region') {
        this.hideInternal();
      }
      this.pushState();
      return;
    }

    if (snapshot.state === 'processing') {
      // NEVER count API wait time toward auto-dismiss!
      this.clearAutoDismissTimer();
      this.pinned = false;
      const settings = this.settingsStore.getOverlaySettings();
      // Silent background mode or overlay disabled: do NOT disturb user while AI is thinking
      if (!settings.showOverlay || settings.hideWhileLoading) {
        this.hideInternal();
      } else {
        this.showInternal();
      }
      return;
    }

    if (snapshot.state === 'success') {
      const settings = this.settingsStore.getOverlaySettings();
      if (settings.windowsNotificationEnabled && this.notificationService) {
        this.notificationService.notifyAiResult(snapshot, settings, () => {
          this.clearAutoDismissTimer();
          this.showInternal();
        });
      }

      if (settings.showOverlay) {
        this.showInternal();
        // Countdown starts ONLY after a successful AI response
        if (settings.autoDismissEnabled && !this.pinned) {
          this.startAutoDismissTimer(settings.autoDismissSeconds * 1000);
        } else {
          this.clearAutoDismissTimer();
          this.pushState();
        }
      } else {
        this.clearAutoDismissTimer();
        this.hideInternal();
        this.pushState();
      }
      return;
    }

    if (snapshot.state === 'error') {
      const settings = this.settingsStore.getOverlaySettings();
      this.clearAutoDismissTimer();
      if (settings.windowsNotificationEnabled && this.notificationService) {
        this.notificationService.notifyAiResult(snapshot, settings, () => {
          this.showInternal();
        });
      }
      if (settings.showOverlay) {
        this.showInternal();
      } else {
        this.hideInternal();
        this.pushState();
      }
      return;
    }

    if (snapshot.state === 'cancelled') {
      this.clearAutoDismissTimer();
      this.hideInternal();
    }
  }

  /**
   * Displays a realistic demo result so users can test overlay appearance, dragging,
   * resizing, opacity, Light/Dark mode, auto-dismiss, F9 and F10 without spending API quota.
   */
  public showDemo(): void {
    const demoSnapshot: AiRequestSnapshot = {
      requestId: Date.now(),
      state: 'success',
      stageText: 'Chế độ xem thử Lớp phủ nổi',
      captureMode: 'region',
      model: this.settingsStore.getAiSettings().model,
      canRetry: false,
      durationMs: 1240,
      completedAt: Date.now(),
      result: {
        success: true,
        question_type: 'multiple_choice',
        question: 'Mảng tổng tiền tố (prefix sum) của mảng [3, 1, 4] là gì?',
        answer: 'D',
        answer_content: '3, 4, 8',
        explanation:
          'Prefix sum tính tổng cộng dồn từ đầu mảng: p[0] = 3, p[1] = 3 + 1 = 4, p[2] = 4 + 4 = 8.',
        confidence: 0.99,
      },
    };

    this.pinned = false;
    this.handleRequestUpdate(demoSnapshot);
  }

  public testWindowsNotification(): { ok: boolean; error?: string } {
    if (!this.notificationService) {
      return { ok: false, error: 'Dịch vụ thông báo Windows chưa được khởi tạo.' };
    }
    const settings = this.settingsStore.getOverlaySettings();
    return this.notificationService.sendDemoNotification(settings.windowsNotificationSilent, () => {
      this.showDemo();
    });
  }

  public setPinned(pinned: boolean): void {
    this.pinned = pinned;
    if (pinned) {
      this.clearAutoDismissTimer();
    } else if (this.visible && this.snapshot.state === 'success') {
      const settings = this.settingsStore.getOverlaySettings();
      if (settings.autoDismissEnabled) {
        this.startAutoDismissTimer(settings.autoDismissSeconds * 1000);
        return;
      }
    }
    this.pushState();
  }

  public dismiss(): void {
    this.clearAutoDismissTimer();
    this.hideInternal();
  }

  public toggle(): void {
    if (this.visible) {
      this.dismiss();
      return;
    }

    if (this.snapshot.state === 'idle') {
      // Nothing captured yet: show a brief helpful ready/demo state or keep hidden? Show Demo preview!
      this.showDemo();
      return;
    }

    // Re-show last result without forcing auto-dismiss so user can inspect it calmly
    this.clearAutoDismissTimer();
    this.showInternal();
  }

  /**
   * Hides the Floating Overlay immediately before desktopCapturer captures the screen
   * so it NEVER appears inside screenshots.
   */
  public async hideTemporarilyForCapture(): Promise<void> {
    if (!this.visible || !this.window || this.window.isDestroyed()) {
      return;
    }

    this.clearAutoDismissTimer();
    this.visible = false;
    try {
      this.window.setOpacity(0);
      this.window.hide();
    } catch {
      // Ignore hide errors
    }
    // Wait for Windows DWM compositor to repaint cleanly without overlay
    await sleep(110);
  }

  private ensureWindow(): BrowserWindow {
    if (this.window && !this.window.isDestroyed()) {
      return this.window;
    }

    const settings = this.settingsStore.getOverlaySettings();
    const bounds = this.computeCurrentBounds(settings);

    const win = new BrowserWindow({
      x: bounds.x,
      y: bounds.y,
      width: bounds.width,
      height: bounds.height,
      minWidth: OVERLAY_MIN_WIDTH,
      minHeight: OVERLAY_MIN_HEIGHT,
      maxWidth: OVERLAY_MAX_WIDTH,
      maxHeight: OVERLAY_MAX_HEIGHT,
      frame: false,
      transparent: true,
      backgroundColor: '#00000000',
      alwaysOnTop: true,
      skipTaskbar: true,
      focusable: false,
      resizable: true,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      hasShadow: false,
      show: false,
      webPreferences: {
        preload: path.join(__dirname, '../../preload/preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        webSecurity: true,
      },
    });

    win.setAlwaysOnTop(true, 'screen-saver');
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    win.setOpacity(settings.opacity);

    win.webContents.on('did-finish-load', () => {
      this.isLoaded = true;
      this.pushState();
    });

    win.on('moved', () => {
      if (this.applyingProgrammaticBounds || !this.visible) return;
      this.scheduleSaveUserBounds(true);
    });

    win.on('resized', () => {
      if (this.applyingProgrammaticBounds || !this.visible) return;
      this.scheduleSaveUserBounds(false);
    });

    win.on('closed', () => {
      this.window = null;
      this.visible = false;
      this.isLoaded = false;
      this.clearAutoDismissTimer();
    });

    const devServerUrl = process.env.VITE_DEV_SERVER_URL;
    if (devServerUrl) {
      void win.loadURL(`${devServerUrl.replace(/\/$/, '')}/overlay.html`);
    } else {
      const htmlPath = path.join(__dirname, '../../../renderer/overlay.html');
      void win.loadFile(htmlPath);
    }

    this.window = win;
    return win;
  }

  private scheduleSaveUserBounds(movedByUser: boolean): void {
    if (this.boundsSaveTimer) {
      clearTimeout(this.boundsSaveTimer);
    }
    this.boundsSaveTimer = setTimeout(() => {
      if (!this.window || this.window.isDestroyed()) return;
      const b = this.window.getBounds();
      const patch: Partial<OverlaySettings> = movedByUser
        ? {
            position: 'custom',
            customX: b.x,
            customY: b.y,
            width: b.width,
            height: b.height,
          }
        : {
            width: b.width,
            height: b.height,
          };
      const updated = this.settingsStore.updateOverlaySettings(patch);
      this.onSettingsPersisted?.(updated);
      this.pushState();
    }, 240);
  }

  private computeCurrentBounds(settings: OverlaySettings) {
    // Anchor preset to the display currently under the user's cursor (or primary display)
    const display =
      settings.position === 'custom' &&
      typeof settings.customX === 'number' &&
      typeof settings.customY === 'number'
        ? screen.getDisplayNearestPoint({ x: settings.customX, y: settings.customY })
        : screen.getDisplayNearestPoint(screen.getCursorScreenPoint());

    return computeOverlayBounds(settings, display.workArea);
  }

  private syncWindowAppearance(settings: OverlaySettings): void {
    if (!this.window || this.window.isDestroyed()) return;

    const bounds = this.computeCurrentBounds(settings);
    this.applyingProgrammaticBounds = true;
    try {
      this.window.setBounds(bounds);
      this.window.setOpacity(settings.opacity);
      this.window.setAlwaysOnTop(true, 'screen-saver');
    } finally {
      setTimeout(() => {
        this.applyingProgrammaticBounds = false;
      }, 60);
    }
  }

  private showInternal(): void {
    const win = this.ensureWindow();
    const settings = this.settingsStore.getOverlaySettings();
    this.syncWindowAppearance(settings);
    this.visible = true;

    if (!win.isVisible()) {
      // Non-focus-stealing show on Windows
      win.showInactive();
    }
    win.setAlwaysOnTop(true, 'screen-saver');
    win.setOpacity(settings.opacity);
    this.pushState();
  }

  private hideInternal(): void {
    this.visible = false;
    if (this.window && !this.window.isDestroyed() && this.window.isVisible()) {
      this.window.hide();
    }
    this.pushState();
  }

  private startAutoDismissTimer(durationMs: number): void {
    this.clearAutoDismissTimer();
    this.totalAutoDismissMs = durationMs;
    this.dismissDeadlineMs = Date.now() + durationMs;
    this.pushState();

    this.dismissInterval = setInterval(() => {
      if (this.dismissDeadlineMs === null) {
        this.clearAutoDismissTimer();
        return;
      }

      const remaining = this.dismissDeadlineMs - Date.now();
      if (remaining <= 0) {
        this.clearAutoDismissTimer();
        this.hideInternal();
        return;
      }

      this.pushState();
    }, 200);
  }

  private clearAutoDismissTimer(): void {
    if (this.dismissInterval) {
      clearInterval(this.dismissInterval);
      this.dismissInterval = null;
    }
    this.dismissDeadlineMs = null;
    this.totalAutoDismissMs = null;
  }

  private pushState(): void {
    if (!this.window || this.window.isDestroyed() || !this.isLoaded) return;
    this.window.webContents.send(IPC_CHANNELS.OVERLAY_EVENT_STATE_UPDATED, this.getStatePayload());
  }

  public dispose(): void {
    this.clearAutoDismissTimer();
    if (this.boundsSaveTimer) {
      clearTimeout(this.boundsSaveTimer);
      this.boundsSaveTimer = null;
    }
    if (this.window && !this.window.isDestroyed()) {
      this.window.destroy();
    }
    this.window = null;
  }
}
