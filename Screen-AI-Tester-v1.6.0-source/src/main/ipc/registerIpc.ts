import { app, clipboard, ipcMain, nativeTheme, shell } from 'electron';
import { IPC_CHANNELS } from '../../shared/constants/ipcChannels';
import {
  APP_META,
  INPUT_ACTIONS,
  formatKeyboardLabel,
  formatMouseButtonLabel,
} from '../../shared/constants/defaults';
import type { AiAnalysisMode, AiSettings } from '../../shared/types/ai';
import type {
  AppInfo,
  DashboardStatus,
  DefaultInputBindingView,
  GeneralSettings,
  InputActionId,
  MouseInputMode,
  PingResult,
  ThemeMode,
  UiScale,
} from '../../shared/types/app';
import type { CaptureOutcome, CaptureResult, ScreenshotSettings } from '../../shared/types/capture';
import type { InputDeviceType } from '../../shared/types/input';
import type { OverlaySettings } from '../../shared/types/overlay';
import type { DataDirectoryInfo } from '../settings/dataDir';
import { SettingsStore } from '../settings/settingsStore';
import { UnifiedInputManager } from '../hotkeys/unifiedInputManager';
import { CaptureService } from '../capture/captureService';
import { RequestManager } from '../ai/requestManager';
import { ResultOverlayManager } from '../windows/resultOverlay';
import { TrayManager } from '../tray/trayManager';
import { UpdateManager } from '../updater/updateManager';

function stripRawBase64ForRenderer(outcome: CaptureOutcome): CaptureOutcome {
  if (!outcome.ok) return outcome;
  return {
    ...outcome,
    base64: '',
  };
}

export interface AppLifecycleHooks {
  dataDirInfo: DataDirectoryInfo;
  onApplyUiScale: (scale: UiScale) => void;
  onQuitCompletely: () => void;
}

export function registerIpcHandlers(
  settingsStore: SettingsStore,
  inputManager: UnifiedInputManager,
  captureService: CaptureService,
  requestManager: RequestManager,
  resultOverlay: ResultOverlayManager,
  trayManager: TrayManager,
  updateManager: UpdateManager,
  lifecycle: AppLifecycleHooks
): void {
  ipcMain.handle(IPC_CHANNELS.APP_GET_INFO, (): AppInfo => {
    return {
      name: APP_META.name,
      version: app.getVersion(),
      electronVersion: process.versions.electron,
      chromeVersion: process.versions.chrome,
      nodeVersion: process.versions.node,
      platform: process.platform,
      arch: process.arch,
      isPackaged: app.isPackaged,
      isPortableMode: lifecycle.dataDirInfo.isPortableMode,
      dataDir: lifecycle.dataDirInfo.dataDir,
      displays: captureService.getConnectedDisplays(),
    };
  });

  ipcMain.handle(IPC_CHANNELS.APP_GET_DASHBOARD_STATUS, (): DashboardStatus => {
    const runtime = inputManager.getRuntimeStatus();
    const aiConfig = requestManager.getConfigStatus();
    const bindingsView: DefaultInputBindingView[] = INPUT_ACTIONS.map((action) => {
      const kb = runtime.settings.bindings
        .filter((b) => b.action === action.id && b.type === 'keyboard')
        .map((b) => formatKeyboardLabel(b.code))
        .join(', ');
      const ms = runtime.settings.bindings
        .filter((b) => b.action === action.id && b.type === 'mouse')
        .map((b) => formatMouseButtonLabel(b.code))
        .join(', ');

      return {
        action: action.id,
        label: action.label,
        keyboard: kb || 'Chưa gán',
        mouse: runtime.settings.mouseEnabled ? ms || 'Chưa gán' : 'Đã tắt chuột',
      };
    });

    return {
      apiStatus: aiConfig.connectionStatus,
      currentModel: aiConfig.settings.model,
      mouseMode: runtime.settings.mouseMode,
      mouseEnabled: runtime.settings.mouseEnabled,
      bindings: bindingsView,
      phaseLabel: 'v1.0.0 — Sẵn sàng hoạt động',
    };
  });

  ipcMain.handle(IPC_CHANNELS.APP_PING, (): PingResult => {
    return {
      ok: true,
      timestamp: Date.now(),
      message: 'Kết nối IPC bảo mật giữa Main Process và Renderer hoạt động ổn định.',
    };
  });

  ipcMain.handle(IPC_CHANNELS.APP_SET_THEME_SOURCE, (_event, theme: ThemeMode): void => {
    if (theme === 'dark' || theme === 'light' || theme === 'system') {
      nativeTheme.themeSource = theme;
      settingsStore.setTheme(theme);
      resultOverlay.updateTheme(theme);
    }
  });

  ipcMain.handle(IPC_CHANNELS.APP_GET_GENERAL_SETTINGS, () => {
    return settingsStore.getGeneralSettings();
  });

  ipcMain.handle(
    IPC_CHANNELS.APP_UPDATE_GENERAL_SETTINGS,
    (_event, patch: Partial<GeneralSettings>) => {
      const updated = settingsStore.updateGeneralSettings(patch);
      inputManager.setMasterEnabled(updated.assistantEnabled);
      trayManager.setAssistantEnabled(updated.assistantEnabled);
      trayManager.setMinimizeToTray(updated.minimizeToTrayOnClose);
      lifecycle.onApplyUiScale(updated.uiScale);
      if (!updated.assistantEnabled) {
        void requestManager.cancelActiveRequest();
        resultOverlay.dismiss();
      }
      return updated;
    }
  );

  ipcMain.handle(IPC_CHANNELS.APP_QUIT_COMPLETELY, () => {
    lifecycle.onQuitCompletely();
  });

  ipcMain.handle(IPC_CHANNELS.APP_OPEN_DATA_DIR, async () => {
    await shell.openPath(lifecycle.dataDirInfo.dataDir);
  });

  ipcMain.handle(IPC_CHANNELS.APP_READ_CLIPBOARD, (): string => {
    return clipboard.readText() || '';
  });

  // Phase 2: Unified Input IPC Handlers
  ipcMain.handle(IPC_CHANNELS.INPUT_GET_STATUS, () => {
    return inputManager.getRuntimeStatus();
  });

  ipcMain.handle(
    IPC_CHANNELS.INPUT_ADD_OR_REPLACE_BINDING,
    (
      _event,
      payload: {
        action: InputActionId;
        type: InputDeviceType;
        code: string;
        replaceBindingId?: string;
      }
    ) => {
      return inputManager.saveBinding(payload);
    }
  );

  ipcMain.handle(IPC_CHANNELS.INPUT_REMOVE_BINDING, (_event, bindingId: string) => {
    return inputManager.removeBinding(bindingId);
  });

  ipcMain.handle(
    IPC_CHANNELS.INPUT_SET_MOUSE_CONFIG,
    (_event, payload: { mouseEnabled?: boolean; mouseMode?: MouseInputMode }) => {
      return inputManager.setMouseConfig(payload);
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.INPUT_RESET_DEFAULTS,
    (_event, scope: 'all' | 'keyboard' | 'mouse') => {
      return inputManager.resetDefaults(scope);
    }
  );

  ipcMain.handle(IPC_CHANNELS.INPUT_SET_CAPTURE_MODE, (_event, active: boolean) => {
    inputManager.setMouseCaptureMode(Boolean(active));
  });

  ipcMain.handle(IPC_CHANNELS.INPUT_SET_TEST_MODE, (_event, active: boolean) => {
    inputManager.setMouseTestMode(Boolean(active));
  });

  ipcMain.handle(IPC_CHANNELS.INPUT_SET_KEYBOARD_PAUSED, (_event, paused: boolean) => {
    inputManager.setKeyboardPaused(Boolean(paused));
  });

  // Phase 3: Screenshot IPC Handlers
  ipcMain.handle(IPC_CHANNELS.CAPTURE_GET_SETTINGS, () => {
    return captureService.getSettings();
  });

  ipcMain.handle(
    IPC_CHANNELS.CAPTURE_UPDATE_SETTINGS,
    (_event, patch: Partial<ScreenshotSettings>) => {
      return captureService.updateSettings(patch);
    }
  );

  ipcMain.handle(IPC_CHANNELS.CAPTURE_GET_DISPLAYS, () => {
    return captureService.getConnectedDisplays();
  });

  ipcMain.handle(IPC_CHANNELS.CAPTURE_RUN_FULLSCREEN, async () => {
    const outcome = await captureService.captureFullScreen();
    return stripRawBase64ForRenderer(outcome);
  });

  ipcMain.handle(IPC_CHANNELS.CAPTURE_RUN_REGION, async () => {
    const outcome = await captureService.captureRegion();
    return stripRawBase64ForRenderer(outcome);
  });

  ipcMain.handle(IPC_CHANNELS.CAPTURE_GET_LAST_RESULT, (): CaptureResult | null => {
    const last = captureService.getLastCapture();
    return last ? { ...last, base64: '' } : null;
  });

  ipcMain.handle(IPC_CHANNELS.CAPTURE_CLEAR_LAST_RESULT, () => {
    captureService.clearLastCapture();
  });

  // Phase 4: AI Configuration & Request Management IPC Handlers
  ipcMain.handle(IPC_CHANNELS.AI_GET_CONFIG_STATUS, () => {
    return requestManager.getConfigStatus();
  });

  ipcMain.handle(IPC_CHANNELS.AI_SAVE_API_KEY, (_event, apiKey: string) => {
    return requestManager.saveApiKey(apiKey);
  });

  ipcMain.handle(IPC_CHANNELS.AI_DELETE_API_KEY, () => {
    return requestManager.deleteApiKey();
  });

  ipcMain.handle(IPC_CHANNELS.AI_UPDATE_SETTINGS, (_event, patch: Partial<AiSettings>) => {
    return requestManager.updateAiSettings(patch);
  });

  ipcMain.handle(
    IPC_CHANNELS.AI_TEST_CONNECTION,
    (_event, override?: { apiKey?: string; model?: string; strictModel?: boolean }) => {
      return requestManager.testConnection(override);
    }
  );

  ipcMain.handle(IPC_CHANNELS.AI_LIST_MODELS, (_event, apiKeyOverride?: string) => {
    return requestManager.listAvailableModels(apiKeyOverride);
  });

  ipcMain.handle(IPC_CHANNELS.AI_GET_REQUEST_SNAPSHOT, () => {
    return requestManager.getSnapshot();
  });

  ipcMain.handle(
    IPC_CHANNELS.AI_ANALYZE_LAST_CAPTURE,
    (_event, analysisMode?: AiAnalysisMode) => {
      return requestManager.analyzeLastCapture(analysisMode);
    }
  );

  ipcMain.handle(IPC_CHANNELS.AI_CANCEL_REQUEST, () => {
    return requestManager.cancelActiveRequest();
  });

  ipcMain.handle(IPC_CHANNELS.AI_RETRY_REQUEST, () => {
    return requestManager.retryLastRequest();
  });

  ipcMain.handle(IPC_CHANNELS.AI_GET_QUOTA_SNAPSHOT, () => {
    return requestManager.getQuotaSnapshot();
  });

  ipcMain.handle(
    IPC_CHANNELS.AI_UPDATE_QUOTA_MODEL,
    (
      _event,
      modelId: string,
      patch: { usedToday?: number; dailyLimit?: number; clearLock?: boolean }
    ) => {
      return requestManager.updateQuotaModel(modelId, patch);
    }
  );

  ipcMain.handle(IPC_CHANNELS.AI_RESET_QUOTA, () => {
    return requestManager.resetAllQuota();
  });

  // Phase 5: Floating Overlay IPC Handlers
  ipcMain.handle(IPC_CHANNELS.OVERLAY_GET_SETTINGS, () => {
    return settingsStore.getOverlaySettings();
  });

  ipcMain.handle(
    IPC_CHANNELS.OVERLAY_UPDATE_SETTINGS,
    (_event, patch: Partial<OverlaySettings>) => {
      const updated = resultOverlay.applySettings(patch);
      inputManager.setObserveRightClick(updated.dismissOnRightClick);
      return updated;
    }
  );

  ipcMain.handle(IPC_CHANNELS.OVERLAY_RESET_SETTINGS, () => {
    const reset = resultOverlay.resetSettings();
    inputManager.setObserveRightClick(reset.dismissOnRightClick);
    return reset;
  });

  ipcMain.handle(IPC_CHANNELS.OVERLAY_SHOW_DEMO, () => {
    resultOverlay.showDemo();
  });

  ipcMain.handle(IPC_CHANNELS.OVERLAY_DISMISS, () => {
    resultOverlay.dismiss();
  });

  ipcMain.handle(IPC_CHANNELS.OVERLAY_TOGGLE, () => {
    resultOverlay.toggle();
  });

  ipcMain.handle(IPC_CHANNELS.OVERLAY_SET_PINNED, (_event, pinned: boolean) => {
    resultOverlay.setPinned(Boolean(pinned));
  });

  ipcMain.handle(IPC_CHANNELS.OVERLAY_GET_STATE, () => {
    return resultOverlay.getStatePayload();
  });

  ipcMain.handle(IPC_CHANNELS.OVERLAY_COPY_TEXT, (_event, text: string) => {
    if (typeof text === 'string' && text.length > 0) {
      clipboard.writeText(text);
    }
  });

  ipcMain.handle(IPC_CHANNELS.OVERLAY_TEST_NOTIFICATION, () => {
    return resultOverlay.testWindowsNotification();
  });

  // Auto-Updater IPC Handlers
  ipcMain.handle(IPC_CHANNELS.UPDATE_GET_STATUS, () => {
    return updateManager.getStatus();
  });

  ipcMain.handle(IPC_CHANNELS.UPDATE_CHECK, () => {
    return updateManager.checkForUpdates(false);
  });

  ipcMain.handle(IPC_CHANNELS.UPDATE_DOWNLOAD_AND_INSTALL, () => {
    return updateManager.downloadAndInstall();
  });

  ipcMain.handle(IPC_CHANNELS.UPDATE_CANCEL_DOWNLOAD, () => {
    updateManager.cancelDownload();
  });

  ipcMain.handle(IPC_CHANNELS.UPDATE_OPEN_RELEASE_PAGE, () => {
    return updateManager.openReleasePage();
  });
}
