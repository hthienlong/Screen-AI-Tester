import { app, BrowserWindow, shell } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import type { UiScale } from '../../shared/types/app';

function resolveWindowIconPath(): string | undefined {
  const candidates = [
    path.join(process.resourcesPath, 'assets', 'icon.png'),
    path.join(app.getAppPath(), 'assets', 'icon.png'),
    path.resolve(__dirname, '../../../../assets/icon.png'),
  ];
  return candidates.find((p) => fs.existsSync(p));
}

export function createMainWindow(initialUiScale: UiScale = 100): BrowserWindow {
  const iconPath = resolveWindowIconPath();

  const mainWindow = new BrowserWindow({
    title: 'Screen AI Tester',
    width: 1140,
    height: 750,
    minWidth: 920,
    minHeight: 620,
    show: false,
    icon: iconPath,
    backgroundColor: '#0c0d10',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, '../../preload/preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      spellcheck: false,
    },
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow.webContents.setZoomFactor(initialUiScale / 100);
    mainWindow.show();
  });

  mainWindow.webContents.on('preload-error', (_event, preloadPath, error) => {
    console.error(`[Preload Error] ${preloadPath}:`, error);
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  const devServerUrl = process.env.VITE_DEV_SERVER_URL;
  if (devServerUrl) {
    void mainWindow.loadURL(devServerUrl);
  } else {
    const indexPath = path.join(__dirname, '../../../renderer/index.html');
    void mainWindow.loadFile(indexPath);
  }

  return mainWindow;
}
