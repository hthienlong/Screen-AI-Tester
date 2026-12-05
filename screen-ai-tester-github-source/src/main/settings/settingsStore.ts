import { app } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_AI_SETTINGS,
  DEFAULT_INPUT_SETTINGS,
  DEFAULT_OVERLAY_SETTINGS,
  DEFAULT_SCREENSHOT_SETTINGS,
} from '../../shared/constants/defaults';
import type { AiSettings } from '../../shared/types/ai';
import type { GeneralSettings, ThemeMode, UiScale } from '../../shared/types/app';
import type { ScreenshotSettings } from '../../shared/types/capture';
import type { InputBindingItem, InputSettings } from '../../shared/types/input';
import type { OverlayPositionPreset, OverlaySettings } from '../../shared/types/overlay';
import { clampOverlaySize } from '../../shared/utils/overlayMath';

export const DEFAULT_GENERAL_SETTINGS: GeneralSettings = {
  assistantEnabled: true,
  minimizeToTrayOnClose: true,
  uiScale: 100,
  onboardingCompleted: false,
};

export interface PersistedAppSettings {
  version: 1;
  theme: ThemeMode;
  general: GeneralSettings;
  input: InputSettings;
  screenshot: ScreenshotSettings;
  ai: AiSettings;
  overlay: OverlaySettings;
}

function cloneDefaultSettings(): PersistedAppSettings {
  return {
    version: 1,
    theme: 'dark',
    general: { ...DEFAULT_GENERAL_SETTINGS },
    input: {
      mouseEnabled: DEFAULT_INPUT_SETTINGS.mouseEnabled,
      mouseMode: DEFAULT_INPUT_SETTINGS.mouseMode,
      bindings: DEFAULT_INPUT_SETTINGS.bindings.map((b) => ({ ...b })),
    },
    screenshot: { ...DEFAULT_SCREENSHOT_SETTINGS },
    ai: { ...DEFAULT_AI_SETTINGS },
    overlay: { ...DEFAULT_OVERLAY_SETTINGS },
  };
}

function sanitizeBindings(raw: unknown): InputBindingItem[] {
  if (!Array.isArray(raw)) {
    return DEFAULT_INPUT_SETTINGS.bindings.map((b) => ({ ...b }));
  }

  const validActions = new Set([
    'capture_full',
    'capture_region',
    'dismiss_overlay',
    'toggle_overlay',
  ]);

  const cleaned: InputBindingItem[] = [];
  const seenKeys = new Set<string>();

  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const candidate = item as Record<string, unknown>;
    const id = typeof candidate.id === 'string' && candidate.id.trim() ? candidate.id.trim() : '';
    const action = typeof candidate.action === 'string' ? candidate.action : '';
    const type = candidate.type === 'keyboard' || candidate.type === 'mouse' ? candidate.type : null;
    const code = typeof candidate.code === 'string' ? candidate.code.trim() : '';

    if (!id || !validActions.has(action) || !type || !code) continue;

    const dedupeKey = `${type}:${code.toUpperCase()}`;
    if (seenKeys.has(dedupeKey)) continue;
    seenKeys.add(dedupeKey);

    cleaned.push({
      id,
      action: action as InputBindingItem['action'],
      type,
      code,
    });
  }

  return cleaned;
}

function sanitizeScreenshotSettings(raw: unknown): ScreenshotSettings {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_SCREENSHOT_SETTINGS };
  }
  const obj = raw as Record<string, unknown>;
  const monitorSelection =
    typeof obj.monitorSelection === 'string' && obj.monitorSelection.trim()
      ? obj.monitorSelection.trim()
      : DEFAULT_SCREENSHOT_SETTINGS.monitorSelection;

  const imageFormat =
    obj.imageFormat === 'jpeg' || obj.imageFormat === 'png'
      ? obj.imageFormat
      : DEFAULT_SCREENSHOT_SETTINGS.imageFormat;

  const qualityRaw = typeof obj.imageQuality === 'number' ? obj.imageQuality : 90;
  const imageQuality = Math.max(70, Math.min(100, Math.round(qualityRaw)));

  const maxResolution =
    obj.maxResolution === 'original' ||
    obj.maxResolution === '2560' ||
    obj.maxResolution === '1920' ||
    obj.maxResolution === '1600'
      ? obj.maxResolution
      : DEFAULT_SCREENSHOT_SETTINGS.maxResolution;

  return {
    monitorSelection,
    imageFormat,
    imageQuality,
    maxResolution,
  };
}

function sanitizeAiSettings(raw: unknown): AiSettings {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_AI_SETTINGS };
  }
  const obj = raw as Record<string, unknown>;
  const model =
    typeof obj.model === 'string' && obj.model.trim()
      ? obj.model.trim()
      : DEFAULT_AI_SETTINGS.model;
  const timeoutRaw =
    typeof obj.timeoutMs === 'number' ? obj.timeoutMs : DEFAULT_AI_SETTINGS.timeoutMs;
  const timeoutMs = Math.max(5_000, Math.min(120_000, Math.round(timeoutRaw)));

  return {
    provider: 'gemini',
    model,
    timeoutMs,
  };
}

function sanitizeOverlaySettings(raw: unknown): OverlaySettings {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_OVERLAY_SETTINGS };
  }
  const obj = raw as Record<string, unknown>;
  // Smooth migration: if upgrading from an older config without minimalMode / dismissOnRightClick, apply subtle compact defaults
  const isLegacyOverlayConfig = typeof obj.minimalMode !== 'boolean';
  const isPreSubtleConfig = typeof obj.dismissOnRightClick !== 'boolean';
  const minimalMode = isLegacyOverlayConfig
    ? DEFAULT_OVERLAY_SETTINGS.minimalMode
    : (obj.minimalMode as boolean);
  const hideWhileLoading =
    typeof obj.hideWhileLoading === 'boolean'
      ? obj.hideWhileLoading
      : DEFAULT_OVERLAY_SETTINGS.hideWhileLoading;
  const dismissOnRightClick = isPreSubtleConfig
    ? DEFAULT_OVERLAY_SETTINGS.dismissOnRightClick
    : (obj.dismissOnRightClick as boolean);

  const validPositions: OverlayPositionPreset[] = [
    'top-left',
    'top-right',
    'bottom-left',
    'bottom-right',
    'custom',
  ];
  const position = validPositions.includes(obj.position as OverlayPositionPreset)
    ? (obj.position as OverlayPositionPreset)
    : DEFAULT_OVERLAY_SETTINGS.position;

  const customX =
    typeof obj.customX === 'number' && Number.isFinite(obj.customX)
      ? Math.round(obj.customX)
      : null;
  const customY =
    typeof obj.customY === 'number' && Number.isFinite(obj.customY)
      ? Math.round(obj.customY)
      : null;

  const size = isLegacyOverlayConfig
    ? { width: DEFAULT_OVERLAY_SETTINGS.width, height: DEFAULT_OVERLAY_SETTINGS.height }
    : clampOverlaySize(
        typeof obj.width === 'number' ? obj.width : DEFAULT_OVERLAY_SETTINGS.width,
        typeof obj.height === 'number' ? obj.height : DEFAULT_OVERLAY_SETTINGS.height
      );

  const opacityRaw = isPreSubtleConfig
    ? DEFAULT_OVERLAY_SETTINGS.opacity
    : typeof obj.opacity === 'number' && Number.isFinite(obj.opacity)
    ? obj.opacity
    : DEFAULT_OVERLAY_SETTINGS.opacity;
  const opacity = Math.max(0.15, Math.min(1, Math.round(opacityRaw * 100) / 100));

  const autoDismissEnabled =
    typeof obj.autoDismissEnabled === 'boolean'
      ? obj.autoDismissEnabled
      : DEFAULT_OVERLAY_SETTINGS.autoDismissEnabled;

  const autoDismissRaw =
    typeof obj.autoDismissSeconds === 'number' && Number.isFinite(obj.autoDismissSeconds)
      ? obj.autoDismissSeconds
      : DEFAULT_OVERLAY_SETTINGS.autoDismissSeconds;
  const autoDismissSeconds = Math.max(2, Math.min(60, Math.round(autoDismissRaw)));

  const showExplanation = isLegacyOverlayConfig
    ? DEFAULT_OVERLAY_SETTINGS.showExplanation
    : typeof obj.showExplanation === 'boolean'
    ? obj.showExplanation
    : DEFAULT_OVERLAY_SETTINGS.showExplanation;

  const showConfidence = isLegacyOverlayConfig
    ? DEFAULT_OVERLAY_SETTINGS.showConfidence
    : typeof obj.showConfidence === 'boolean'
    ? obj.showConfidence
    : DEFAULT_OVERLAY_SETTINGS.showConfidence;

  return {
    minimalMode,
    hideWhileLoading,
    dismissOnRightClick,
    position,
    customX,
    customY,
    width: size.width,
    height: size.height,
    opacity,
    autoDismissEnabled,
    autoDismissSeconds,
    showExplanation,
    showConfidence,
  };
}

function sanitizeGeneralSettings(raw: unknown): GeneralSettings {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_GENERAL_SETTINGS };
  }
  const obj = raw as Record<string, unknown>;
  const assistantEnabled =
    typeof obj.assistantEnabled === 'boolean'
      ? obj.assistantEnabled
      : DEFAULT_GENERAL_SETTINGS.assistantEnabled;

  const minimizeToTrayOnClose =
    typeof obj.minimizeToTrayOnClose === 'boolean'
      ? obj.minimizeToTrayOnClose
      : DEFAULT_GENERAL_SETTINGS.minimizeToTrayOnClose;

  const validScales: UiScale[] = [90, 100, 110, 125];
  const uiScale = validScales.includes(obj.uiScale as UiScale)
    ? (obj.uiScale as UiScale)
    : DEFAULT_GENERAL_SETTINGS.uiScale;

  const onboardingCompleted =
    typeof obj.onboardingCompleted === 'boolean'
      ? obj.onboardingCompleted
      : DEFAULT_GENERAL_SETTINGS.onboardingCompleted;

  return {
    assistantEnabled,
    minimizeToTrayOnClose,
    uiScale,
    onboardingCompleted,
  };
}

export class SettingsStore {
  private readonly filePath: string;
  private cache: PersistedAppSettings;

  constructor(customDir?: string) {
    const dir = customDir ?? app.getPath('userData');
    this.filePath = path.join(dir, 'settings.json');
    this.cache = this.loadFromDisk();
  }

  private loadFromDisk(): PersistedAppSettings {
    const defaults = cloneDefaultSettings();
    try {
      if (!fs.existsSync(this.filePath)) {
        return defaults;
      }
      const rawText = fs.readFileSync(this.filePath, 'utf8');
      const parsed = JSON.parse(rawText) as Record<string, unknown>;

      const theme: ThemeMode =
        parsed.theme === 'dark' || parsed.theme === 'light' || parsed.theme === 'system'
          ? parsed.theme
          : defaults.theme;

      const rawInput = (parsed.input && typeof parsed.input === 'object'
        ? parsed.input
        : {}) as Record<string, unknown>;

      const mouseEnabled =
        typeof rawInput.mouseEnabled === 'boolean'
          ? rawInput.mouseEnabled
          : defaults.input.mouseEnabled;

      const mouseMode =
        rawInput.mouseMode === 'exclusive' || rawInput.mouseMode === 'passthrough'
          ? rawInput.mouseMode
          : defaults.input.mouseMode;

      const bindings =
        rawInput.bindings !== undefined
          ? sanitizeBindings(rawInput.bindings)
          : defaults.input.bindings;

      const screenshot = sanitizeScreenshotSettings(parsed.screenshot);
      const ai = sanitizeAiSettings(parsed.ai);
      const overlay = sanitizeOverlaySettings(parsed.overlay);
      const general = sanitizeGeneralSettings(parsed.general);

      return {
        version: 1,
        theme,
        general,
        input: {
          mouseEnabled,
          mouseMode,
          bindings,
        },
        screenshot,
        ai,
        overlay,
      };
    } catch (err) {
      console.error('[SettingsStore] Failed to load settings, using defaults:', err);
      return defaults;
    }
  }

  private saveToDisk(): void {
    try {
      const dir = path.dirname(this.filePath);
      fs.mkdirSync(dir, { recursive: true });
      const tempPath = `${this.filePath}.tmp`;
      fs.writeFileSync(tempPath, JSON.stringify(this.cache, null, 2), 'utf8');
      fs.renameSync(tempPath, this.filePath);
    } catch (err) {
      console.error('[SettingsStore] Failed to persist settings:', err);
    }
  }

  public getAll(): PersistedAppSettings {
    return {
      version: this.cache.version,
      theme: this.cache.theme,
      general: { ...this.cache.general },
      input: {
        mouseEnabled: this.cache.input.mouseEnabled,
        mouseMode: this.cache.input.mouseMode,
        bindings: this.cache.input.bindings.map((b) => ({ ...b })),
      },
      screenshot: { ...this.cache.screenshot },
      ai: { ...this.cache.ai },
      overlay: { ...this.cache.overlay },
    };
  }

  public getGeneralSettings(): GeneralSettings {
    return { ...this.cache.general };
  }

  public updateGeneralSettings(patch: Partial<GeneralSettings>): GeneralSettings {
    const merged = sanitizeGeneralSettings({
      ...this.cache.general,
      ...patch,
    });
    this.cache = {
      ...this.cache,
      general: merged,
    };
    this.saveToDisk();
    return { ...merged };
  }

  public getInputSettings(): InputSettings {
    return this.getAll().input;
  }

  public updateInputSettings(nextInput: InputSettings): void {
    this.cache = {
      ...this.cache,
      input: {
        mouseEnabled: nextInput.mouseEnabled,
        mouseMode: nextInput.mouseMode,
        bindings: nextInput.bindings.map((b) => ({ ...b })),
      },
    };
    this.saveToDisk();
  }

  public getScreenshotSettings(): ScreenshotSettings {
    return { ...this.cache.screenshot };
  }

  public updateScreenshotSettings(patch: Partial<ScreenshotSettings>): ScreenshotSettings {
    const merged = sanitizeScreenshotSettings({
      ...this.cache.screenshot,
      ...patch,
    });
    this.cache = {
      ...this.cache,
      screenshot: merged,
    };
    this.saveToDisk();
    return { ...merged };
  }

  public getAiSettings(): AiSettings {
    return { ...this.cache.ai };
  }

  public updateAiSettings(patch: Partial<AiSettings>): AiSettings {
    const merged = sanitizeAiSettings({
      ...this.cache.ai,
      ...patch,
    });
    this.cache = {
      ...this.cache,
      ai: merged,
    };
    this.saveToDisk();
    return { ...merged };
  }

  public getOverlaySettings(): OverlaySettings {
    return { ...this.cache.overlay };
  }

  public updateOverlaySettings(patch: Partial<OverlaySettings>): OverlaySettings {
    const merged = sanitizeOverlaySettings({
      ...this.cache.overlay,
      ...patch,
    });
    this.cache = {
      ...this.cache,
      overlay: merged,
    };
    this.saveToDisk();
    return { ...merged };
  }

  public resetOverlaySettings(): OverlaySettings {
    this.cache = {
      ...this.cache,
      overlay: { ...DEFAULT_OVERLAY_SETTINGS },
    };
    this.saveToDisk();
    return { ...DEFAULT_OVERLAY_SETTINGS };
  }

  public setTheme(theme: ThemeMode): void {
    this.cache = {
      ...this.cache,
      theme,
    };
    this.saveToDisk();
  }

  public getFilePath(): string {
    return this.filePath;
  }
}
