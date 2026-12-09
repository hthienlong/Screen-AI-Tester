import { app, BrowserWindow, Menu, nativeTheme } from 'electron';
import { IPC_CHANNELS } from '../shared/constants/ipcChannels';
import { redactSensitiveText } from '../shared/utils/aiValidation';
import { createMainWindow } from './windows/mainWindow';
import { ResultOverlayManager } from './windows/resultOverlay';
import { registerIpcHandlers } from './ipc/registerIpc';
import { resolveDataDirectory } from './settings/dataDir';
import { SettingsStore } from './settings/settingsStore';
import { SecretStore } from './settings/secretStore';
import { UnifiedInputManager } from './hotkeys/unifiedInputManager';
import { CaptureService } from './capture/captureService';
import { GeminiProvider } from './ai/geminiProvider';
import { ClaudeProvider } from './ai/claudeProvider';
import { OpenAiCompatibleProvider } from './ai/openAiCompatibleProvider';
import { QuotaTracker } from './ai/quotaTracker';
import { RequestManager } from './ai/requestManager';
import { TrayManager } from './tray/trayManager';
import { UpdateManager } from './updater/updateManager';
import { NotificationService } from './notifications/notificationService';

let mainWindow: BrowserWindow | null = null;
let inputManager: UnifiedInputManager | null = null;
let captureService: CaptureService | null = null;
let requestManager: RequestManager | null = null;
let resultOverlay: ResultOverlayManager | null = null;
let trayManager: TrayManager | null = null;
let updateManager: UpdateManager | null = null;
let isQuitting = false;

// Global crash guardrails — never log raw API keys
process.on('uncaughtException', (err) => {
  console.error('[Main uncaughtException]', redactSensitiveText(err.stack || err.message));
});

process.on('unhandledRejection', (reason) => {
  const msg = reason instanceof Error ? reason.stack || reason.message : String(reason);
  console.error('[Main unhandledRejection]', redactSensitiveText(msg));
});

function sendToMainWindow(channel: string, payload: unknown): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, payload);
  }
}

function showOrFocusMainWindow(): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    if (mainWindow.isMinimized()) {
      mainWindow.restore();
    }
    mainWindow.show();
    mainWindow.focus();
  }
}

function quitCompletely(): void {
  isQuitting = true;
  app.quit();
}

// Ensure Windows 10/11 Toast Notifications display "Screen AI Tester" & official icon cleanly
if (process.platform === 'win32') {
  app.setAppUserModelId('com.screenaitester.app');
}

// Enforce single instance on Windows
const gotSingleInstanceLock = app.requestSingleInstanceLock();

if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    showOrFocusMainWindow();
  });

  app.whenReady().then(() => {
    const dataDirInfo = resolveDataDirectory();
    const settingsStore = new SettingsStore(dataDirInfo.dataDir);
    const secretStore = new SecretStore(dataDirInfo.dataDir);
    const general = settingsStore.getGeneralSettings();

    nativeTheme.themeSource = settingsStore.getAll().theme;
    Menu.setApplicationMenu(null);

    const notificationService = new NotificationService();
    resultOverlay = new ResultOverlayManager(
      settingsStore,
      () => {
        if (resultOverlay) {
          sendToMainWindow(IPC_CHANNELS.OVERLAY_EVENT_STATE_UPDATED, resultOverlay.getStatePayload());
        }
      },
      notificationService
    );

    captureService = new CaptureService(settingsStore, {
      onBeforeDesktopCapture: async () => {
        await resultOverlay?.hideTemporarilyForCapture();
      },
      onCaptureCompleted: (outcome) => {
        const sanitized = outcome.ok ? { ...outcome, base64: '' } : outcome;
        sendToMainWindow(IPC_CHANNELS.CAPTURE_EVENT_COMPLETED, sanitized);
      },
    });

    const quotaTracker = new QuotaTracker(dataDirInfo.dataDir, (quota) => {
      sendToMainWindow(IPC_CHANNELS.AI_EVENT_QUOTA_UPDATED, quota);
    });

    const providers = {
      gemini: new GeminiProvider(),
      claude: new ClaudeProvider(),
      custom: new OpenAiCompatibleProvider(),
    };
    requestManager = new RequestManager(
      settingsStore,
      secretStore,
      captureService,
      providers,
      {
        onRequestUpdated: (snapshot) => {
          sendToMainWindow(IPC_CHANNELS.AI_EVENT_REQUEST_UPDATED, snapshot);
          resultOverlay?.handleRequestUpdate(snapshot);
        },
        onConfigUpdated: (status) => {
          sendToMainWindow(IPC_CHANNELS.AI_EVENT_CONFIG_UPDATED, status);
        },
        onQuotaUpdated: (quota) => {
          sendToMainWindow(IPC_CHANNELS.AI_EVENT_QUOTA_UPDATED, quota);
        },
      },
      quotaTracker
    );

    inputManager = new UnifiedInputManager(settingsStore, {
      onTriggered: (event) => {
        sendToMainWindow(IPC_CHANNELS.INPUT_EVENT_TRIGGERED, event);
      },
      onMouseCaptured: (event) => {
        sendToMainWindow(IPC_CHANNELS.INPUT_EVENT_MOUSE_CAPTURED, event);
      },
      onMouseTest: (event) => {
        sendToMainWindow(IPC_CHANNELS.INPUT_EVENT_MOUSE_TEST, event);
      },
      onStatusChanged: (status) => {
        sendToMainWindow(IPC_CHANNELS.INPUT_EVENT_STATUS_CHANGED, status);
      },
      onRightClick: () => {
        if (resultOverlay?.isVisible() && settingsStore.getOverlaySettings().dismissOnRightClick) {
          resultOverlay.dismiss();
        }
      },
    });

    inputManager.onAction((event) => {
      if (!requestManager || !resultOverlay) return;
      if (event.action === 'capture_full') {
        void requestManager.runCaptureAndAnalyze('fullscreen', 'fast');
      } else if (event.action === 'capture_deep') {
        void requestManager.runCaptureAndAnalyze('fullscreen', 'deep');
      } else if (event.action === 'capture_region') {
        void requestManager.runCaptureAndAnalyze('region');
      } else if (event.action === 'dismiss_overlay') {
        void requestManager.cancelActiveRequest();
        resultOverlay.dismiss();
      } else if (event.action === 'toggle_overlay') {
        resultOverlay.toggle();
      }
    });

    trayManager = new TrayManager({
      onShowMainWindow: () => showOrFocusMainWindow(),
      onToggleAssistantEnabled: (enabled) => {
        const updated = settingsStore.updateGeneralSettings({ assistantEnabled: enabled });
        inputManager?.setMasterEnabled(updated.assistantEnabled);
        trayManager?.setAssistantEnabled(updated.assistantEnabled);
        if (!updated.assistantEnabled) {
          void requestManager?.cancelActiveRequest();
          resultOverlay?.dismiss();
        }
        sendToMainWindow(IPC_CHANNELS.APP_EVENT_GENERAL_SETTINGS_UPDATED, updated);
      },
      onCaptureFullScreen: () => {
        void requestManager?.runCaptureAndAnalyze('fullscreen');
      },
      onCaptureRegion: () => {
        void requestManager?.runCaptureAndAnalyze('region');
      },
      onToggleOverlay: () => {
        resultOverlay?.toggle();
      },
      onToggleMinimizeToTray: (enabled) => {
        const updated = settingsStore.updateGeneralSettings({ minimizeToTrayOnClose: enabled });
        trayManager?.setMinimizeToTray(updated.minimizeToTrayOnClose);
        sendToMainWindow(IPC_CHANNELS.APP_EVENT_GENERAL_SETTINGS_UPDATED, updated);
      },
      onQuitCompletely: () => quitCompletely(),
    });

    updateManager = new UpdateManager({
      isPortableMode: dataDirInfo.isPortableMode,
      onStatusChanged: (status) => {
        sendToMainWindow(IPC_CHANNELS.UPDATE_EVENT_STATUS_CHANGED, status);
      },
      onQuitForUpdate: () => quitCompletely(),
    });

    registerIpcHandlers(
      settingsStore,
      inputManager,
      captureService,
      requestManager,
      resultOverlay,
      trayManager,
      updateManager,
      {
        dataDirInfo,
        onApplyUiScale: (scale) => {
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.setZoomFactor(scale / 100);
          }
        },
        onQuitCompletely: () => quitCompletely(),
      }
    );

    mainWindow = createMainWindow(general.uiScale);
    trayManager.start(general.assistantEnabled, general.minimizeToTrayOnClose);
    resultOverlay.warmUp();
    inputManager.setObserveRightClick(settingsStore.getOverlaySettings().dismissOnRightClick);
    inputManager.start(general.assistantEnabled);

    // Silently refresh live model list for the active provider on startup if an API key is already saved
    setTimeout(() => {
      void requestManager?.refreshActiveModelsSilently();
    }, 1200);

    // Silent background update check 4 seconds after launch (never disturbs user if offline or up-to-date)
    setTimeout(() => {
      void updateManager?.checkForUpdates(true);
    }, 4000);

    mainWindow.on('close', (event) => {
      const currentGeneral = settingsStore.getGeneralSettings();
      if (!isQuitting && currentGeneral.minimizeToTrayOnClose) {
        event.preventDefault();
        // Reset any temporary Settings capture/test modes when hiding silently to tray
        inputManager?.setMouseCaptureMode(false);
        inputManager?.setMouseTestMode(false);
        inputManager?.setKeyboardPaused(false);
        mainWindow?.hide();
      }
    });

    mainWindow.on('closed', () => {
      inputManager?.setMouseCaptureMode(false);
      inputManager?.setMouseTestMode(false);
      inputManager?.setKeyboardPaused(false);
      mainWindow = null;
      if (isQuitting) {
        resultOverlay?.dispose();
      }
    });

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        mainWindow = createMainWindow(settingsStore.getGeneralSettings().uiScale);
      } else {
        showOrFocusMainWindow();
      }
    });
  });

  app.on('before-quit', () => {
    isQuitting = true;
  });

  app.on('will-quit', () => {
    updateManager?.dispose();
    requestManager?.dispose();
    captureService?.dispose();
    resultOverlay?.dispose();
    inputManager?.dispose();
    trayManager?.dispose();
  });

  app.on('window-all-closed', () => {
    if (isQuitting && process.platform !== 'darwin') {
      app.quit();
    }
  });
}
