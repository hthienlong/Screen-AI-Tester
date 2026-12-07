export const IPC_CHANNELS = {
  APP_GET_INFO: 'app:get-info',
  APP_GET_DASHBOARD_STATUS: 'app:get-dashboard-status',
  APP_PING: 'app:ping',
  APP_SET_THEME_SOURCE: 'app:set-theme-source',
  APP_GET_GENERAL_SETTINGS: 'app:get-general-settings',
  APP_UPDATE_GENERAL_SETTINGS: 'app:update-general-settings',
  APP_EVENT_GENERAL_SETTINGS_UPDATED: 'app:event-general-settings-updated',
  APP_QUIT_COMPLETELY: 'app:quit-completely',
  APP_OPEN_DATA_DIR: 'app:open-data-dir',
  APP_READ_CLIPBOARD: 'app:read-clipboard',

  // Phase 2: Unified Input Management
  INPUT_GET_STATUS: 'input:get-status',
  INPUT_ADD_OR_REPLACE_BINDING: 'input:add-or-replace-binding',
  INPUT_REMOVE_BINDING: 'input:remove-binding',
  INPUT_SET_MOUSE_CONFIG: 'input:set-mouse-config',
  INPUT_RESET_DEFAULTS: 'input:reset-defaults',
  INPUT_SET_CAPTURE_MODE: 'input:set-capture-mode',
  INPUT_SET_TEST_MODE: 'input:set-test-mode',
  INPUT_SET_KEYBOARD_PAUSED: 'input:set-keyboard-paused',

  // Main -> Renderer push events
  INPUT_EVENT_TRIGGERED: 'input:event-triggered',
  INPUT_EVENT_MOUSE_CAPTURED: 'input:event-mouse-captured',
  INPUT_EVENT_MOUSE_TEST: 'input:event-mouse-test',
  INPUT_EVENT_STATUS_CHANGED: 'input:event-status-changed',

  // Phase 3: Screenshot System
  CAPTURE_GET_SETTINGS: 'capture:get-settings',
  CAPTURE_UPDATE_SETTINGS: 'capture:update-settings',
  CAPTURE_GET_DISPLAYS: 'capture:get-displays',
  CAPTURE_RUN_FULLSCREEN: 'capture:run-fullscreen',
  CAPTURE_RUN_REGION: 'capture:run-region',
  CAPTURE_GET_LAST_RESULT: 'capture:get-last-result',
  CAPTURE_CLEAR_LAST_RESULT: 'capture:clear-last-result',
  CAPTURE_EVENT_COMPLETED: 'capture:event-completed',

  // Region Selection Overlay <-> Main
  SELECTION_CONFIRM: 'selection:confirm',
  SELECTION_CANCEL: 'selection:cancel',
  SELECTION_ACTIVE_DISPLAY: 'selection:active-display',
  SELECTION_EVENT_CLEAR_DRAFT: 'selection:event-clear-draft',

  // Phase 4: Gemini AI & Request Management
  AI_GET_CONFIG_STATUS: 'ai:get-config-status',
  AI_SAVE_API_KEY: 'ai:save-api-key',
  AI_DELETE_API_KEY: 'ai:delete-api-key',
  AI_UPDATE_SETTINGS: 'ai:update-settings',
  AI_TEST_CONNECTION: 'ai:test-connection',
  AI_LIST_MODELS: 'ai:list-models',
  AI_GET_REQUEST_SNAPSHOT: 'ai:get-request-snapshot',
  AI_ANALYZE_LAST_CAPTURE: 'ai:analyze-last-capture',
  AI_CANCEL_REQUEST: 'ai:cancel-request',
  AI_RETRY_REQUEST: 'ai:retry-request',
  AI_GET_QUOTA_SNAPSHOT: 'ai:get-quota-snapshot',
  AI_UPDATE_QUOTA_MODEL: 'ai:update-quota-model',
  AI_RESET_QUOTA: 'ai:reset-quota',
  AI_EVENT_REQUEST_UPDATED: 'ai:event-request-updated',
  AI_EVENT_CONFIG_UPDATED: 'ai:event-config-updated',
  AI_EVENT_QUOTA_UPDATED: 'ai:event-quota-updated',

  // Phase 5: Floating Result Overlay
  OVERLAY_GET_SETTINGS: 'overlay:get-settings',
  OVERLAY_UPDATE_SETTINGS: 'overlay:update-settings',
  OVERLAY_RESET_SETTINGS: 'overlay:reset-settings',
  OVERLAY_SHOW_DEMO: 'overlay:show-demo',
  OVERLAY_DISMISS: 'overlay:dismiss',
  OVERLAY_TOGGLE: 'overlay:toggle',
  OVERLAY_SET_PINNED: 'overlay:set-pinned',
  OVERLAY_GET_STATE: 'overlay:get-state',
  OVERLAY_COPY_TEXT: 'overlay:copy-text',
  OVERLAY_TEST_NOTIFICATION: 'overlay:test-notification',
  OVERLAY_EVENT_STATE_UPDATED: 'overlay:event-state-updated',

  // Auto-Updater (GitHub Releases)
  UPDATE_GET_STATUS: 'update:get-status',
  UPDATE_CHECK: 'update:check',
  UPDATE_DOWNLOAD_AND_INSTALL: 'update:download-and-install',
  UPDATE_CANCEL_DOWNLOAD: 'update:cancel-download',
  UPDATE_OPEN_RELEASE_PAGE: 'update:open-release-page',
  UPDATE_EVENT_STATUS_CHANGED: 'update:event-status-changed',
} as const;

export type IpcChannel = (typeof IPC_CHANNELS)[keyof typeof IPC_CHANNELS];
