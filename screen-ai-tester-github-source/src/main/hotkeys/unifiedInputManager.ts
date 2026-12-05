import crypto from 'node:crypto';
import {
  DEFAULT_INPUT_BINDINGS,
  DEFAULT_INPUT_SETTINGS,
  formatKeyboardLabel,
  formatMouseButtonLabel,
  getActionLabel,
} from '../../shared/constants/defaults';
import type { InputActionId, MouseInputMode } from '../../shared/types/app';
import type {
  BindingRegistrationStatus,
  InputBindingItem,
  InputDeviceType,
  InputMutationResult,
  InputRuntimeStatus,
  InputSettings,
  InputTriggeredEvent,
  MouseButtonCode,
  MouseCapturedEvent,
  MouseHookState,
  MouseTestEvent,
} from '../../shared/types/input';
import { SettingsStore } from '../settings/settingsStore';
import { KeyboardManager } from './keyboardManager';
import { MouseHookManager } from '../mouse/mouseHookManager';
import {
  findBindingConflict,
  normalizeBindingCode,
} from '../../shared/utils/inputValidation';

export { findBindingConflict, normalizeBindingCode };

export interface UnifiedInputListeners {
  onTriggered: (event: InputTriggeredEvent) => void;
  onMouseCaptured: (event: MouseCapturedEvent) => void;
  onMouseTest: (event: MouseTestEvent) => void;
  onStatusChanged: (status: InputRuntimeStatus) => void;
  onRightClick?: () => void;
}

export class UnifiedInputManager {
  private readonly keyboardManager = new KeyboardManager();
  private readonly mouseHookManager: MouseHookManager;
  private readonly actionHandlers = new Set<(event: InputTriggeredEvent) => void>();

  private settings: InputSettings;
  private masterEnabled = true;
  private observeRightClick = false;
  private keyboardStatuses: Record<string, BindingRegistrationStatus> = {};
  private mouseHookState: MouseHookState = 'disabled';
  private mouseHookError: string | undefined;

  constructor(
    private readonly settingsStore: SettingsStore,
    private readonly listeners: UnifiedInputListeners
  ) {
    this.settings = this.settingsStore.getInputSettings();
    this.mouseHookManager = new MouseHookManager({
      onInput: (button, swallowed, timestamp) => {
        this.handleMouseInput(button, swallowed, timestamp);
      },
      onCaptured: (button, timestamp) => {
        this.listeners.onMouseCaptured({
          button,
          displayLabel: formatMouseButtonLabel(button),
          timestamp,
        });
      },
      onTest: (button, swallowed, timestamp) => {
        const matched = this.settings.bindings.find(
          (b) => b.type === 'mouse' && b.code.toUpperCase() === button.toUpperCase()
        );
        this.listeners.onMouseTest({
          button,
          displayLabel: formatMouseButtonLabel(button),
          swallowed,
          matchedAction: matched?.action,
          timestamp,
        });
      },
      onStateChange: (state, errorMessage) => {
        this.mouseHookState = state;
        this.mouseHookError = errorMessage;
        this.emitStatusChanged();
      },
    });
  }

  public start(masterEnabled = true): void {
    this.masterEnabled = masterEnabled;
    this.syncAll();
  }

  public setMasterEnabled(enabled: boolean): void {
    if (this.masterEnabled === enabled) return;
    this.masterEnabled = enabled;
    this.syncAll();
  }

  public setObserveRightClick(active: boolean): void {
    if (this.observeRightClick === active) return;
    this.observeRightClick = active;
    this.syncAll();
  }

  public onAction(handler: (event: InputTriggeredEvent) => void): () => void {
    this.actionHandlers.add(handler);
    return () => {
      this.actionHandlers.delete(handler);
    };
  }

  public getRuntimeStatus(): InputRuntimeStatus {
    const registrationStatuses: Record<string, BindingRegistrationStatus> = {
      ...this.keyboardStatuses,
    };

    for (const binding of this.settings.bindings) {
      if (binding.type === 'mouse') {
        const isHookHealthy = !this.settings.mouseEnabled || this.mouseHookState !== 'error';
        registrationStatuses[binding.id] = {
          bindingId: binding.id,
          registered: this.settings.mouseEnabled && this.mouseHookState === 'running',
          error: !isHookHealthy ? this.mouseHookError : undefined,
        };
      }
    }

    return {
      settings: {
        mouseEnabled: this.settings.mouseEnabled,
        mouseMode: this.settings.mouseMode,
        bindings: this.settings.bindings.map((b) => ({ ...b })),
      },
      registrationStatuses,
      mouseHookState: this.mouseHookState,
      mouseHookError: this.mouseHookError,
    };
  }

  public saveBinding(payload: {
    action: InputActionId;
    type: InputDeviceType;
    code: string;
    replaceBindingId?: string;
  }): InputMutationResult {
    const normalizedCode = normalizeBindingCode(payload.type, payload.code);
    if (!normalizedCode) {
      return {
        ok: false,
        error: 'Mã phím hoặc nút chuột không hợp lệ.',
        status: this.getRuntimeStatus(),
      };
    }

    const conflict = findBindingConflict(
      this.settings.bindings,
      payload.type,
      normalizedCode,
      payload.replaceBindingId
    );

    if (conflict) {
      const displayCode =
        payload.type === 'keyboard'
          ? formatKeyboardLabel(normalizedCode)
          : formatMouseButtonLabel(normalizedCode);
      const conflictActionName = getActionLabel(conflict.action);
      return {
        ok: false,
        conflictWithAction: conflict.action,
        error: `Xung đột: "${displayCode}" đã được gán cho chức năng "${conflictActionName}". Hãy gỡ hoặc đổi gán cũ trước.`,
        status: this.getRuntimeStatus(),
      };
    }

    const nextBindings = this.settings.bindings.map((b) => ({ ...b }));
    if (payload.replaceBindingId) {
      const idx = nextBindings.findIndex((b) => b.id === payload.replaceBindingId);
      if (idx >= 0) {
        nextBindings[idx] = {
          ...nextBindings[idx],
          action: payload.action,
          type: payload.type,
          code: normalizedCode,
        };
      } else {
        nextBindings.push({
          id: `${payload.type}-${crypto.randomUUID().slice(0, 8)}`,
          action: payload.action,
          type: payload.type,
          code: normalizedCode,
        });
      }
    } else {
      nextBindings.push({
        id: `${payload.type}-${crypto.randomUUID().slice(0, 8)}`,
        action: payload.action,
        type: payload.type,
        code: normalizedCode,
      });
    }

    this.settings = {
      ...this.settings,
      bindings: nextBindings,
    };
    this.persistAndSync();

    const status = this.getRuntimeStatus();
    // Check if Electron failed to register the newly saved keyboard shortcut
    if (payload.type === 'keyboard') {
      const saved = this.settings.bindings.find(
        (b) => b.type === 'keyboard' && b.code.toUpperCase() === normalizedCode.toUpperCase()
      );
      const reg = saved ? status.registrationStatuses[saved.id] : undefined;
      if (reg && !reg.registered && reg.error) {
        return {
          ok: false,
          error: reg.error,
          status,
        };
      }
    }

    return { ok: true, status };
  }

  public removeBinding(bindingId: string): InputMutationResult {
    this.settings = {
      ...this.settings,
      bindings: this.settings.bindings.filter((b) => b.id !== bindingId),
    };
    this.persistAndSync();
    return { ok: true, status: this.getRuntimeStatus() };
  }

  public setMouseConfig(payload: {
    mouseEnabled?: boolean;
    mouseMode?: MouseInputMode;
  }): InputMutationResult {
    this.settings = {
      ...this.settings,
      mouseEnabled: payload.mouseEnabled ?? this.settings.mouseEnabled,
      mouseMode: payload.mouseMode ?? this.settings.mouseMode,
    };
    this.persistAndSync();
    return { ok: true, status: this.getRuntimeStatus() };
  }

  public resetDefaults(scope: 'all' | 'keyboard' | 'mouse'): InputMutationResult {
    if (scope === 'all') {
      this.settings = {
        mouseEnabled: DEFAULT_INPUT_SETTINGS.mouseEnabled,
        mouseMode: DEFAULT_INPUT_SETTINGS.mouseMode,
        bindings: DEFAULT_INPUT_BINDINGS.map((b) => ({ ...b })),
      };
    } else if (scope === 'keyboard') {
      const keptMouse = this.settings.bindings.filter((b) => b.type === 'mouse');
      const defaultKb = DEFAULT_INPUT_BINDINGS.filter((b) => b.type === 'keyboard').map((b) => ({
        ...b,
      }));
      this.settings = {
        ...this.settings,
        bindings: [...defaultKb, ...keptMouse],
      };
    } else if (scope === 'mouse') {
      const keptKb = this.settings.bindings.filter((b) => b.type === 'keyboard');
      const defaultMs = DEFAULT_INPUT_BINDINGS.filter((b) => b.type === 'mouse').map((b) => ({
        ...b,
      }));
      this.settings = {
        ...this.settings,
        mouseEnabled: DEFAULT_INPUT_SETTINGS.mouseEnabled,
        mouseMode: DEFAULT_INPUT_SETTINGS.mouseMode,
        bindings: [...keptKb, ...defaultMs],
      };
    }

    this.persistAndSync();
    return { ok: true, status: this.getRuntimeStatus() };
  }

  public setMouseCaptureMode(active: boolean): void {
    this.mouseHookManager.updateConfig({ captureMode: active });
  }

  public setMouseTestMode(active: boolean): void {
    this.mouseHookManager.updateConfig({ testMode: active });
  }

  public setKeyboardPaused(paused: boolean): void {
    this.keyboardStatuses = this.keyboardManager.setPaused(paused);
    this.emitStatusChanged();
  }

  private persistAndSync(): void {
    this.settingsStore.updateInputSettings(this.settings);
    this.syncAll();
  }

  private syncAll(): void {
    const kbBindings = this.masterEnabled
      ? this.settings.bindings.filter((b) => b.type === 'keyboard')
      : [];
    const msBindings = this.masterEnabled
      ? this.settings.bindings.filter((b) => b.type === 'mouse')
      : [];

    this.keyboardStatuses = this.keyboardManager.sync(kbBindings, (binding) => {
      this.dispatchTriggered({
        action: binding.action,
        actionLabel: getActionLabel(binding.action),
        source: 'keyboard',
        code: binding.code,
        displayLabel: formatKeyboardLabel(binding.code),
        swallowed: true,
        timestamp: Date.now(),
      });
    });

    const helperButtons = msBindings.map((b) => b.code);
    if (this.masterEnabled && this.settings.mouseEnabled && this.observeRightClick) {
      helperButtons.push('RMB');
    }

    this.mouseHookManager.updateConfig({
      enabled: this.masterEnabled && this.settings.mouseEnabled,
      mode: this.settings.mouseMode,
      boundButtons: helperButtons,
    });

    this.emitStatusChanged();
  }

  private handleMouseInput(button: MouseButtonCode, swallowed: boolean, timestamp: number): void {
    if (!this.masterEnabled || !this.settings.mouseEnabled) return;

    const matched = this.settings.bindings.find(
      (b) => b.type === 'mouse' && b.code.toUpperCase() === button.toUpperCase()
    );
    if (!matched) {
      if (button.toUpperCase() === 'RMB' && this.observeRightClick) {
        this.listeners.onRightClick?.();
      }
      return;
    }

    this.dispatchTriggered({
      action: matched.action,
      actionLabel: getActionLabel(matched.action),
      source: 'mouse',
      code: matched.code,
      displayLabel: formatMouseButtonLabel(matched.code),
      swallowed,
      timestamp,
    });
  }

  private dispatchTriggered(event: InputTriggeredEvent): void {
    this.listeners.onTriggered(event);
    for (const handler of this.actionHandlers) {
      try {
        handler(event);
      } catch (err) {
        console.error('[UnifiedInputManager] Action handler error:', err);
      }
    }
  }

  private emitStatusChanged(): void {
    this.listeners.onStatusChanged(this.getRuntimeStatus());
  }

  public dispose(): void {
    this.keyboardManager.dispose();
    this.mouseHookManager.dispose();
  }
}
