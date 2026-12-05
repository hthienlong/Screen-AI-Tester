import { app, Menu, nativeImage, Tray } from 'electron';
import fs from 'node:fs';
import path from 'node:path';

export interface TrayCallbacks {
  onShowMainWindow: () => void;
  onToggleAssistantEnabled: (enabled: boolean) => void;
  onCaptureFullScreen: () => void;
  onCaptureRegion: () => void;
  onToggleOverlay: () => void;
  onToggleMinimizeToTray: (enabled: boolean) => void;
  onQuitCompletely: () => void;
}

export class TrayManager {
  private tray: Tray | null = null;
  private assistantEnabled = true;
  private minimizeToTray = true;

  constructor(private readonly callbacks: TrayCallbacks) {}

  private resolveTrayIcon() {
    const candidates = [
      path.join(process.resourcesPath, 'assets', 'tray-icon.png'),
      path.join(app.getAppPath(), 'assets', 'tray-icon.png'),
      path.resolve(__dirname, '../../../../assets/tray-icon.png'),
      path.join(app.getAppPath(), 'assets', 'icon.png'),
    ];

    for (const candidate of candidates) {
      if (fs.existsSync(candidate)) {
        const img = nativeImage.createFromPath(candidate);
        if (!img.isEmpty()) {
          return img.resize({ width: 16, height: 16 });
        }
      }
    }

    return nativeImage.createEmpty();
  }

  public start(assistantEnabled: boolean, minimizeToTray: boolean): void {
    this.assistantEnabled = assistantEnabled;
    this.minimizeToTray = minimizeToTray;
    if (this.tray) return;

    this.tray = new Tray(this.resolveTrayIcon());
    this.updateTooltip();
    this.tray.on('click', () => {
      this.callbacks.onShowMainWindow();
    });
    this.tray.on('double-click', () => {
      this.callbacks.onShowMainWindow();
    });

    this.rebuildMenu();
  }

  public setAssistantEnabled(enabled: boolean): void {
    this.assistantEnabled = enabled;
    this.updateTooltip();
    this.rebuildMenu();
  }

  public setMinimizeToTray(enabled: boolean): void {
    this.minimizeToTray = enabled;
    this.rebuildMenu();
  }

  private updateTooltip(): void {
    if (!this.tray) return;
    this.tray.setToolTip(
      this.assistantEnabled
        ? 'Screen AI Tester — Đang BẬT (Chạy nền)'
        : 'Screen AI Tester — Đang TẮT'
    );
  }

  private rebuildMenu(): void {
    if (!this.tray) return;

    const menu = Menu.buildFromTemplate([
      {
        label: this.assistantEnabled ? 'Trợ lý chụp màn hình: Đang BẬT' : 'Trợ lý chụp màn hình: Đang TẮT',
        type: 'checkbox',
        checked: this.assistantEnabled,
        click: (menuItem) => {
          this.callbacks.onToggleAssistantEnabled(menuItem.checked);
        },
      },
      { type: 'separator' },
      {
        label: 'Mở bảng điều khiển',
        click: () => this.callbacks.onShowMainWindow(),
      },
      {
        label: 'Chụp toàn màn hình',
        enabled: this.assistantEnabled,
        click: () => this.callbacks.onCaptureFullScreen(),
      },
      {
        label: 'Chụp vùng chọn',
        enabled: this.assistantEnabled,
        click: () => this.callbacks.onCaptureRegion(),
      },
      {
        label: 'Ẩn / Hiện đáp án gần nhất',
        click: () => this.callbacks.onToggleOverlay(),
      },
      { type: 'separator' },
      {
        label: 'Chạy nền khi bấm X',
        type: 'checkbox',
        checked: this.minimizeToTray,
        click: (menuItem) => {
          this.callbacks.onToggleMinimizeToTray(menuItem.checked);
        },
      },
      { type: 'separator' },
      {
        label: 'Thoát hoàn toàn',
        click: () => this.callbacks.onQuitCompletely(),
      },
    ]);

    this.tray.setContextMenu(menu);
  }

  public dispose(): void {
    if (this.tray) {
      this.tray.destroy();
      this.tray = null;
    }
  }
}
