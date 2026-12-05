import { BrowserWindow, ipcMain, screen } from 'electron';
import path from 'node:path';
import { IPC_CHANNELS } from '../../shared/constants/ipcChannels';
import type { RegionSelectionConfirmPayload } from '../../shared/types/capture';

export type SelectionSessionResult =
  | { confirmed: true; payload: RegionSelectionConfirmPayload }
  | { confirmed: false };

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class SelectionOverlayManager {
  private windows: BrowserWindow[] = [];
  private activeResolver: ((result: SelectionSessionResult) => void) | null = null;
  private ipcRegistered = false;

  constructor() {
    this.registerInternalIpc();
  }

  private registerInternalIpc(): void {
    if (this.ipcRegistered) return;
    this.ipcRegistered = true;

    ipcMain.on(
      IPC_CHANNELS.SELECTION_CONFIRM,
      (_event, payload: RegionSelectionConfirmPayload) => {
        void this.finishSession({ confirmed: true, payload });
      }
    );

    ipcMain.on(IPC_CHANNELS.SELECTION_CANCEL, () => {
      void this.finishSession({ confirmed: false });
    });

    ipcMain.on(IPC_CHANNELS.SELECTION_ACTIVE_DISPLAY, (_event, activeDisplayId: number) => {
      for (const win of this.windows) {
        if (!win.isDestroyed()) {
          win.webContents.send(IPC_CHANNELS.SELECTION_EVENT_CLEAR_DRAFT, activeDisplayId);
        }
      }
    });
  }

  public isActive(): boolean {
    return this.activeResolver !== null;
  }

  public openSelection(): Promise<SelectionSessionResult> {
    if (this.activeResolver) {
      return Promise.resolve({ confirmed: false });
    }

    const displays = screen.getAllDisplays();
    if (displays.length === 0) {
      return Promise.resolve({ confirmed: false });
    }

    const cursorDisplay = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    const devServerUrl = process.env.VITE_DEV_SERVER_URL;

    return new Promise<SelectionSessionResult>((resolve) => {
      this.activeResolver = resolve;
      this.windows = [];

      let focusWindow: BrowserWindow | null = null;

      for (let i = 0; i < displays.length; i += 1) {
        const display = displays[i];
        const label = display.label || `Màn hình ${i + 1}`;
        const win = new BrowserWindow({
          x: display.bounds.x,
          y: display.bounds.y,
          width: display.bounds.width,
          height: display.bounds.height,
          frame: false,
          transparent: true,
          backgroundColor: '#00000000',
          resizable: false,
          movable: false,
          minimizable: false,
          maximizable: false,
          fullscreenable: false,
          skipTaskbar: true,
          hasShadow: false,
          enableLargerThanScreen: true,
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
        win.setBounds(display.bounds);

        const query = new URLSearchParams({
          displayId: String(display.id),
          scale: String(display.scaleFactor),
          label,
        });

        win.once('ready-to-show', () => {
          if (win.isDestroyed()) return;
          // Re-apply exact display DIP bounds to prevent mixed-DPI drift on Windows
          win.setBounds(display.bounds);
          if (display.id === cursorDisplay.id) {
            win.show();
            win.focus();
          } else {
            win.showInactive();
          }
        });

        win.on('closed', () => {
          this.windows = this.windows.filter((w) => w !== win);
          // If user closed overlay externally (e.g. Alt+F4), cancel session cleanly
          if (this.windows.length === 0 && this.activeResolver) {
            const pending = this.activeResolver;
            this.activeResolver = null;
            pending({ confirmed: false });
          }
        });

        if (devServerUrl) {
          void win.loadURL(`${devServerUrl.replace(/\/$/, '')}/selection.html?${query.toString()}`);
        } else {
          const htmlPath = path.join(__dirname, '../../../renderer/selection.html');
          void win.loadFile(htmlPath, {
            query: {
              displayId: String(display.id),
              scale: String(display.scaleFactor),
              label,
            },
          });
        }

        this.windows.push(win);
        if (display.id === cursorDisplay.id) {
          focusWindow = win;
        }
      }

      if (focusWindow && !focusWindow.isDestroyed()) {
        focusWindow.focus();
      }
    });
  }

  public async cancel(): Promise<void> {
    await this.finishSession({ confirmed: false });
  }

  private async finishSession(result: SelectionSessionResult): Promise<void> {
    const resolver = this.activeResolver;
    if (!resolver) return;
    this.activeResolver = null;

    const toClose = [...this.windows];
    this.windows = [];

    for (const win of toClose) {
      if (!win.isDestroyed()) {
        try {
          win.setOpacity(0);
          win.hide();
          win.destroy();
        } catch {
          // Ignore already-destroyed errors
        }
      }
    }

    // Critical: allow Windows DWM compositor to repaint cleanly BEFORE desktopCapturer runs
    if (result.confirmed) {
      await sleep(130);
    }

    resolver(result);
  }

  public dispose(): void {
    void this.cancel();
  }
}
