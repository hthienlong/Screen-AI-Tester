import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import { IPC_CHANNELS } from '../shared/constants/ipcChannels';
import type { ElectronAPI } from '../shared/interfaces/electronApi';
import type { AiConfigStatus, AiRequestSnapshot, QuotaSnapshot } from '../shared/types/ai';
import type { GeneralSettings, ThemeMode } from '../shared/types/app';
import type { CaptureOutcome } from '../shared/types/capture';
import type { OverlayStatePayload } from '../shared/types/overlay';
import type { UpdateStatusPayload } from '../shared/types/update';
import type {
  InputRuntimeStatus,
  InputTriggeredEvent,
  MouseCapturedEvent,
  MouseTestEvent,
} from '../shared/types/input';

function subscribe<T>(channel: string, cb: (payload: T) => void): () => void {
  const listener = (_event: IpcRendererEvent, payload: T) => {
    cb(payload);
  };
  ipcRenderer.on(channel, listener);
  return () => {
    ipcRenderer.removeListener(channel, listener);
  };
}

const electronAPI: ElectronAPI = {
  getAppInfo: () => ipcRenderer.invoke(IPC_CHANNELS.APP_GET_INFO),
  getDashboardStatus: () => ipcRenderer.invoke(IPC_CHANNELS.APP_GET_DASHBOARD_STATUS),
  pingMain: () => ipcRenderer.invoke(IPC_CHANNELS.APP_PING),
  setThemeSource: (theme: ThemeMode) =>
    ipcRenderer.invoke(IPC_CHANNELS.APP_SET_THEME_SOURCE, theme),
  getGeneralSettings: () => ipcRenderer.invoke(IPC_CHANNELS.APP_GET_GENERAL_SETTINGS),
  updateGeneralSettings: (patch) =>
    ipcRenderer.invoke(IPC_CHANNELS.APP_UPDATE_GENERAL_SETTINGS, patch),
  quitAppCompletely: () => ipcRenderer.invoke(IPC_CHANNELS.APP_QUIT_COMPLETELY),
  openDataDirectory: () => ipcRenderer.invoke(IPC_CHANNELS.APP_OPEN_DATA_DIR),
  readClipboardText: () => ipcRenderer.invoke(IPC_CHANNELS.APP_READ_CLIPBOARD),

  // Phase 2: Unified Input APIs
  getInputStatus: () => ipcRenderer.invoke(IPC_CHANNELS.INPUT_GET_STATUS),
  saveInputBinding: (payload) =>
    ipcRenderer.invoke(IPC_CHANNELS.INPUT_ADD_OR_REPLACE_BINDING, payload),
  removeInputBinding: (bindingId) =>
    ipcRenderer.invoke(IPC_CHANNELS.INPUT_REMOVE_BINDING, bindingId),
  setMouseConfig: (payload) => ipcRenderer.invoke(IPC_CHANNELS.INPUT_SET_MOUSE_CONFIG, payload),
  resetInputDefaults: (scope) => ipcRenderer.invoke(IPC_CHANNELS.INPUT_RESET_DEFAULTS, scope),
  setMouseCaptureMode: (active) =>
    ipcRenderer.invoke(IPC_CHANNELS.INPUT_SET_CAPTURE_MODE, active),
  setMouseTestMode: (active) => ipcRenderer.invoke(IPC_CHANNELS.INPUT_SET_TEST_MODE, active),
  setKeyboardPaused: (paused) => ipcRenderer.invoke(IPC_CHANNELS.INPUT_SET_KEYBOARD_PAUSED, paused),

  // Phase 3: Screenshot APIs
  getScreenshotSettings: () => ipcRenderer.invoke(IPC_CHANNELS.CAPTURE_GET_SETTINGS),
  updateScreenshotSettings: (patch) =>
    ipcRenderer.invoke(IPC_CHANNELS.CAPTURE_UPDATE_SETTINGS, patch),
  getDisplays: () => ipcRenderer.invoke(IPC_CHANNELS.CAPTURE_GET_DISPLAYS),
  captureFullscreen: () => ipcRenderer.invoke(IPC_CHANNELS.CAPTURE_RUN_FULLSCREEN),
  captureRegion: () => ipcRenderer.invoke(IPC_CHANNELS.CAPTURE_RUN_REGION),
  getLastCapture: () => ipcRenderer.invoke(IPC_CHANNELS.CAPTURE_GET_LAST_RESULT),
  clearLastCapture: () => ipcRenderer.invoke(IPC_CHANNELS.CAPTURE_CLEAR_LAST_RESULT),

  // Phase 4: AI Configuration & Request Pipeline APIs
  getAiConfigStatus: () => ipcRenderer.invoke(IPC_CHANNELS.AI_GET_CONFIG_STATUS),
  saveApiKey: (apiKey) => ipcRenderer.invoke(IPC_CHANNELS.AI_SAVE_API_KEY, apiKey),
  deleteApiKey: () => ipcRenderer.invoke(IPC_CHANNELS.AI_DELETE_API_KEY),
  updateAiSettings: (patch) => ipcRenderer.invoke(IPC_CHANNELS.AI_UPDATE_SETTINGS, patch),
  testAiConnection: (override) => ipcRenderer.invoke(IPC_CHANNELS.AI_TEST_CONNECTION, override),
  listAiModels: (apiKeyOverride) => ipcRenderer.invoke(IPC_CHANNELS.AI_LIST_MODELS, apiKeyOverride),
  getRequestSnapshot: () => ipcRenderer.invoke(IPC_CHANNELS.AI_GET_REQUEST_SNAPSHOT),
  analyzeLastCapture: (analysisMode) =>
    ipcRenderer.invoke(IPC_CHANNELS.AI_ANALYZE_LAST_CAPTURE, analysisMode),
  cancelActiveRequest: () => ipcRenderer.invoke(IPC_CHANNELS.AI_CANCEL_REQUEST),
  retryLastRequest: () => ipcRenderer.invoke(IPC_CHANNELS.AI_RETRY_REQUEST),
  getQuotaSnapshot: () => ipcRenderer.invoke(IPC_CHANNELS.AI_GET_QUOTA_SNAPSHOT),
  updateQuotaModel: (modelId, patch) =>
    ipcRenderer.invoke(IPC_CHANNELS.AI_UPDATE_QUOTA_MODEL, modelId, patch),
  resetAllQuota: () => ipcRenderer.invoke(IPC_CHANNELS.AI_RESET_QUOTA),

  // Phase 5: Floating Overlay APIs
  getOverlaySettings: () => ipcRenderer.invoke(IPC_CHANNELS.OVERLAY_GET_SETTINGS),
  updateOverlaySettings: (patch) => ipcRenderer.invoke(IPC_CHANNELS.OVERLAY_UPDATE_SETTINGS, patch),
  resetOverlaySettings: () => ipcRenderer.invoke(IPC_CHANNELS.OVERLAY_RESET_SETTINGS),
  showOverlayDemo: () => ipcRenderer.invoke(IPC_CHANNELS.OVERLAY_SHOW_DEMO),
  dismissOverlay: () => ipcRenderer.invoke(IPC_CHANNELS.OVERLAY_DISMISS),
  toggleOverlay: () => ipcRenderer.invoke(IPC_CHANNELS.OVERLAY_TOGGLE),
  setOverlayPinned: (pinned) => ipcRenderer.invoke(IPC_CHANNELS.OVERLAY_SET_PINNED, pinned),
  getOverlayState: () => ipcRenderer.invoke(IPC_CHANNELS.OVERLAY_GET_STATE),
  copyOverlayText: (text) => ipcRenderer.invoke(IPC_CHANNELS.OVERLAY_COPY_TEXT, text),
  testWindowsNotification: () => ipcRenderer.invoke(IPC_CHANNELS.OVERLAY_TEST_NOTIFICATION),

  // Auto-Updater APIs
  getUpdateStatus: () => ipcRenderer.invoke(IPC_CHANNELS.UPDATE_GET_STATUS),
  checkForUpdates: () => ipcRenderer.invoke(IPC_CHANNELS.UPDATE_CHECK),
  downloadAndInstallUpdate: () => ipcRenderer.invoke(IPC_CHANNELS.UPDATE_DOWNLOAD_AND_INSTALL),
  cancelUpdateDownload: () => ipcRenderer.invoke(IPC_CHANNELS.UPDATE_CANCEL_DOWNLOAD),
  openUpdateReleasePage: () => ipcRenderer.invoke(IPC_CHANNELS.UPDATE_OPEN_RELEASE_PAGE),

  // Region Selection Overlay APIs
  confirmRegionSelection: (payload) => ipcRenderer.send(IPC_CHANNELS.SELECTION_CONFIRM, payload),
  cancelRegionSelection: () => ipcRenderer.send(IPC_CHANNELS.SELECTION_CANCEL),
  notifySelectionDisplayActive: (displayId) =>
    ipcRenderer.send(IPC_CHANNELS.SELECTION_ACTIVE_DISPLAY, displayId),
  onClearSelectionDraft: (cb) => subscribe<number>(IPC_CHANNELS.SELECTION_EVENT_CLEAR_DRAFT, cb),

  // Subscriptions
  onInputTriggered: (cb) => subscribe<InputTriggeredEvent>(IPC_CHANNELS.INPUT_EVENT_TRIGGERED, cb),
  onMouseCaptured: (cb) =>
    subscribe<MouseCapturedEvent>(IPC_CHANNELS.INPUT_EVENT_MOUSE_CAPTURED, cb),
  onMouseTest: (cb) => subscribe<MouseTestEvent>(IPC_CHANNELS.INPUT_EVENT_MOUSE_TEST, cb),
  onInputStatusChanged: (cb) =>
    subscribe<InputRuntimeStatus>(IPC_CHANNELS.INPUT_EVENT_STATUS_CHANGED, cb),
  onCaptureCompleted: (cb) => subscribe<CaptureOutcome>(IPC_CHANNELS.CAPTURE_EVENT_COMPLETED, cb),
  onAiRequestUpdated: (cb) =>
    subscribe<AiRequestSnapshot>(IPC_CHANNELS.AI_EVENT_REQUEST_UPDATED, cb),
  onAiConfigUpdated: (cb) => subscribe<AiConfigStatus>(IPC_CHANNELS.AI_EVENT_CONFIG_UPDATED, cb),
  onQuotaUpdated: (cb) => subscribe<QuotaSnapshot>(IPC_CHANNELS.AI_EVENT_QUOTA_UPDATED, cb),
  onOverlayStateUpdated: (cb) =>
    subscribe<OverlayStatePayload>(IPC_CHANNELS.OVERLAY_EVENT_STATE_UPDATED, cb),
  onGeneralSettingsUpdated: (cb) =>
    subscribe<GeneralSettings>(IPC_CHANNELS.APP_EVENT_GENERAL_SETTINGS_UPDATED, cb),
  onUpdateStatusChanged: (cb) =>
    subscribe<UpdateStatusPayload>(IPC_CHANNELS.UPDATE_EVENT_STATUS_CHANGED, cb),
};

contextBridge.exposeInMainWorld('electronAPI', electronAPI);
