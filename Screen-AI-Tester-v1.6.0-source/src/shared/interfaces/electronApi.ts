import type {
  AiAnalysisMode,
  AiConfigStatus,
  AiRequestSnapshot,
  AiSettings,
  FetchModelsResult,
  QuotaSnapshot,
  TestConnectionResult,
} from '../types/ai';
import type {
  AppInfo,
  DashboardStatus,
  DisplayInfo,
  GeneralSettings,
  InputActionId,
  MouseInputMode,
  PingResult,
  ThemeMode,
} from '../types/app';
import type {
  CaptureOutcome,
  CaptureResult,
  RegionSelectionConfirmPayload,
  ScreenshotSettings,
} from '../types/capture';
import type { OverlaySettings, OverlayStatePayload } from '../types/overlay';
import type { UpdateStatusPayload } from '../types/update';
import type {
  InputDeviceType,
  InputMutationResult,
  InputRuntimeStatus,
  InputTriggeredEvent,
  MouseCapturedEvent,
  MouseTestEvent,
} from '../types/input';

export interface ElectronAPI {
  getAppInfo: () => Promise<AppInfo>;
  getDashboardStatus: () => Promise<DashboardStatus>;
  pingMain: () => Promise<PingResult>;
  setThemeSource: (theme: ThemeMode) => Promise<void>;
  getGeneralSettings: () => Promise<GeneralSettings>;
  updateGeneralSettings: (patch: Partial<GeneralSettings>) => Promise<GeneralSettings>;
  quitAppCompletely: () => Promise<void>;
  openDataDirectory: () => Promise<void>;
  readClipboardText: () => Promise<string>;

  // Phase 2: Unified Input APIs
  getInputStatus: () => Promise<InputRuntimeStatus>;
  saveInputBinding: (payload: {
    action: InputActionId;
    type: InputDeviceType;
    code: string;
    replaceBindingId?: string;
  }) => Promise<InputMutationResult>;
  removeInputBinding: (bindingId: string) => Promise<InputMutationResult>;
  setMouseConfig: (payload: {
    mouseEnabled?: boolean;
    mouseMode?: MouseInputMode;
  }) => Promise<InputMutationResult>;
  resetInputDefaults: (scope: 'all' | 'keyboard' | 'mouse') => Promise<InputMutationResult>;
  setMouseCaptureMode: (active: boolean) => Promise<void>;
  setMouseTestMode: (active: boolean) => Promise<void>;
  setKeyboardPaused: (paused: boolean) => Promise<void>;

  // Phase 3: Screenshot APIs
  getScreenshotSettings: () => Promise<ScreenshotSettings>;
  updateScreenshotSettings: (
    patch: Partial<ScreenshotSettings>
  ) => Promise<ScreenshotSettings>;
  getDisplays: () => Promise<DisplayInfo[]>;
  captureFullscreen: () => Promise<CaptureOutcome>;
  captureRegion: () => Promise<CaptureOutcome>;
  getLastCapture: () => Promise<CaptureResult | null>;
  clearLastCapture: () => Promise<void>;

  // Phase 4: AI Configuration & Request Pipeline APIs
  getAiConfigStatus: () => Promise<AiConfigStatus>;
  saveApiKey: (apiKey: string) => Promise<{ ok: boolean; error?: string; status: AiConfigStatus }>;
  deleteApiKey: () => Promise<AiConfigStatus>;
  updateAiSettings: (patch: Partial<AiSettings>) => Promise<AiConfigStatus>;
  testAiConnection: (override?: {
    apiKey?: string;
    model?: string;
    strictModel?: boolean;
  }) => Promise<TestConnectionResult>;
  listAiModels: (apiKeyOverride?: string) => Promise<FetchModelsResult>;
  getRequestSnapshot: () => Promise<AiRequestSnapshot>;
  analyzeLastCapture: (analysisMode?: AiAnalysisMode) => Promise<AiRequestSnapshot>;
  cancelActiveRequest: () => Promise<AiRequestSnapshot>;
  retryLastRequest: () => Promise<AiRequestSnapshot>;
  getQuotaSnapshot: () => Promise<QuotaSnapshot>;
  updateQuotaModel: (
    modelId: string,
    patch: { usedToday?: number; dailyLimit?: number; clearLock?: boolean }
  ) => Promise<QuotaSnapshot>;
  resetAllQuota: () => Promise<QuotaSnapshot>;

  // Phase 5: Floating Overlay APIs
  getOverlaySettings: () => Promise<OverlaySettings>;
  updateOverlaySettings: (patch: Partial<OverlaySettings>) => Promise<OverlaySettings>;
  resetOverlaySettings: () => Promise<OverlaySettings>;
  showOverlayDemo: () => Promise<void>;
  dismissOverlay: () => Promise<void>;
  toggleOverlay: () => Promise<void>;
  setOverlayPinned: (pinned: boolean) => Promise<void>;
  getOverlayState: () => Promise<OverlayStatePayload>;
  copyOverlayText: (text: string) => Promise<void>;
  testWindowsNotification: () => Promise<{ ok: boolean; error?: string }>;

  // Auto-Updater APIs
  getUpdateStatus: () => Promise<UpdateStatusPayload>;
  checkForUpdates: () => Promise<UpdateStatusPayload>;
  downloadAndInstallUpdate: () => Promise<UpdateStatusPayload>;
  cancelUpdateDownload: () => Promise<void>;
  openUpdateReleasePage: () => Promise<void>;

  // Region Selection Overlay APIs
  confirmRegionSelection: (payload: RegionSelectionConfirmPayload) => void;
  cancelRegionSelection: () => void;
  notifySelectionDisplayActive: (displayId: number) => void;
  onClearSelectionDraft: (cb: (activeDisplayId: number) => void) => () => void;

  // Event subscriptions (return unsubscribe function)
  onInputTriggered: (cb: (event: InputTriggeredEvent) => void) => () => void;
  onMouseCaptured: (cb: (event: MouseCapturedEvent) => void) => () => void;
  onMouseTest: (cb: (event: MouseTestEvent) => void) => () => void;
  onInputStatusChanged: (cb: (status: InputRuntimeStatus) => void) => () => void;
  onCaptureCompleted: (cb: (outcome: CaptureOutcome) => void) => () => void;
  onAiRequestUpdated: (cb: (snapshot: AiRequestSnapshot) => void) => () => void;
  onAiConfigUpdated: (cb: (status: AiConfigStatus) => void) => () => void;
  onQuotaUpdated: (cb: (quota: QuotaSnapshot) => void) => () => void;
  onOverlayStateUpdated: (cb: (state: OverlayStatePayload) => void) => () => void;
  onGeneralSettingsUpdated: (cb: (settings: GeneralSettings) => void) => () => void;
  onUpdateStatusChanged: (cb: (status: UpdateStatusPayload) => void) => () => void;
}

declare global {
  interface Window {
    electronAPI: ElectronAPI;
  }
}
