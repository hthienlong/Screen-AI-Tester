export type NavSection =
  | 'dashboard'
  | 'ai-config'
  | 'input-settings'
  | 'screenshot-settings'
  | 'overlay-settings'
  | 'about';

export type ThemeMode = 'dark' | 'light' | 'system';

export type UiScale = 90 | 100 | 110 | 125;

export interface GeneralSettings {
  assistantEnabled: boolean;
  minimizeToTrayOnClose: boolean;
  uiScale: UiScale;
  onboardingCompleted: boolean;
}

export type InputActionId =
  | 'capture_full'
  | 'capture_deep'
  | 'capture_region'
  | 'dismiss_overlay'
  | 'toggle_overlay';

export type MouseInputMode = 'exclusive' | 'passthrough';

export type ApiConnectionStatus = 'not_configured' | 'connected' | 'error';

export interface DisplayInfo {
  id: number;
  label: string;
  width: number;
  height: number;
  scaleFactor: number;
  isPrimary: boolean;
}

export interface DefaultInputBindingView {
  action: InputActionId;
  label: string;
  keyboard: string;
  mouse: string;
}

export interface AppInfo {
  name: string;
  version: string;
  electronVersion: string;
  chromeVersion: string;
  nodeVersion: string;
  platform: string;
  arch: string;
  isPackaged: boolean;
  isPortableMode: boolean;
  dataDir: string;
  displays: DisplayInfo[];
}

export interface DashboardStatus {
  apiStatus: ApiConnectionStatus;
  currentModel: string;
  mouseMode: MouseInputMode;
  mouseEnabled: boolean;
  bindings: DefaultInputBindingView[];
  phaseLabel: string;
}

export interface PingResult {
  ok: boolean;
  timestamp: number;
  message: string;
}
