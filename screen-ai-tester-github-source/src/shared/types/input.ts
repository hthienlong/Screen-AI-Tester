import type { InputActionId, MouseInputMode } from './app';

export type InputDeviceType = 'keyboard' | 'mouse';

export type MouseButtonCode =
  | 'LMB'
  | 'RMB'
  | 'M3'
  | 'M4'
  | 'M5'
  | 'WHEEL_UP'
  | 'WHEEL_DOWN'
  | (string & {});

export interface InputBindingItem {
  id: string;
  action: InputActionId;
  type: InputDeviceType;
  code: string;
}

export interface InputSettings {
  mouseEnabled: boolean;
  mouseMode: MouseInputMode;
  bindings: InputBindingItem[];
}

export interface BindingRegistrationStatus {
  bindingId: string;
  registered: boolean;
  error?: string;
}

export type MouseHookState = 'disabled' | 'starting' | 'running' | 'error';

export interface InputRuntimeStatus {
  settings: InputSettings;
  registrationStatuses: Record<string, BindingRegistrationStatus>;
  mouseHookState: MouseHookState;
  mouseHookError?: string;
}

export interface InputActionMetadata {
  id: InputActionId;
  label: string;
  description: string;
}

export interface InputTriggeredEvent {
  action: InputActionId;
  actionLabel: string;
  source: InputDeviceType;
  code: string;
  displayLabel: string;
  swallowed: boolean;
  timestamp: number;
}

export interface MouseTestEvent {
  button: MouseButtonCode;
  displayLabel: string;
  swallowed: boolean;
  matchedAction?: InputActionId;
  timestamp: number;
}

export interface MouseCapturedEvent {
  button: MouseButtonCode;
  displayLabel: string;
  timestamp: number;
}

export interface InputMutationResult {
  ok: boolean;
  error?: string;
  conflictWithAction?: InputActionId;
  status: InputRuntimeStatus;
}
