import { app, BrowserWindow, Menu, shell, type MenuItemConstructorOptions } from 'electron';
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

  // Enable native right-click Paste / Copy / Cut / Select All on all inputs & selectable text
  mainWindow.webContents.on('context-menu', (_event, params) => {
    const template: MenuItemConstructorOptions[] = [];

    if (params.isEditable) {
      template.push(
        { label: 'Dán (Paste)', role: 'paste', enabled: params.editFlags.canPaste },
        { label: 'Sao chép (Copy)', role: 'copy', enabled: params.editFlags.canCopy },
        { label: 'Cắt (Cut)', role: 'cut', enabled: params.editFlags.canCut },
        { type: 'separator' },
        { label: 'Chọn tất cả', role: 'selectAll', enabled: params.editFlags.canSelectAll }
      );
    } else if (params.selectionText && params.selectionText.trim().length > 0) {
      template.push({ label: 'Sao chép (Copy)', role: 'copy' });
    }

    if (template.length > 0) {
      Menu.buildFromTemplate(template).popup({ window: mainWindow });
    }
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
