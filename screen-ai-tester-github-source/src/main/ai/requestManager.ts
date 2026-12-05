import { GEMINI_MODEL_OPTIONS } from '../../shared/constants/defaults';
import type {
  AiConfigStatus,
  AiRequestSnapshot,
  AiSettings,
  FetchModelsResult,
  GeminiModelOption,
  TestConnectionResult,
} from '../../shared/types/ai';
import type { ApiConnectionStatus } from '../../shared/types/app';
import type { CaptureMode, CaptureOutcome, CaptureResult } from '../../shared/types/capture';
import { CaptureService } from '../capture/captureService';
import { SecretStore } from '../settings/secretStore';
import { SettingsStore } from '../settings/settingsStore';
import type { IAIProvider } from './aiProvider';

export interface RequestManagerListeners {
  onRequestUpdated: (snapshot: AiRequestSnapshot) => void;
  onConfigUpdated: (status: AiConfigStatus) => void;
}

/**
 * Coordinates the Capture -> Gemini AI -> Result pipeline with strict single-active-request
 * state transitions, cancellation, timeout handling, and stale-response rejection.
 */
export class RequestManager {
  private requestCounter = 0;
  private activeAbortController: AbortController | null = null;
  private lastSubmittedCapture: CaptureResult | null = null;

  private connectionStatus: ApiConnectionStatus = 'not_configured';
  private lastConnectionError: string | undefined;
  private lastCheckedAt: number | undefined;
  private availableModels: GeminiModelOption[] = [...GEMINI_MODEL_OPTIONS];

  private snapshot: AiRequestSnapshot = {
    requestId: 0,
    state: 'idle',
    stageText: 'Sẵn sàng chụp và phân tích câu hỏi.',
    canRetry: false,
  };

  constructor(
    private readonly settingsStore: SettingsStore,
    private readonly secretStore: SecretStore,
    private readonly captureService: CaptureService,
    private readonly provider: IAIProvider,
    private readonly listeners: RequestManagerListeners
  ) {
    if (this.secretStore.hasApiKey()) {
      this.connectionStatus = 'connected';
    } else if (this.secretStore.didDecryptionFail()) {
      this.connectionStatus = 'error';
      this.lastConnectionError =
        'Không thể giải mã API Key đã lưu (có thể bản Portable vừa chuyển sang máy khác). Hãy nhập lại API Key.';
    }
  }

  public getConfigStatus(): AiConfigStatus {
    const hasKey = this.secretStore.hasApiKey();
    return {
      settings: this.settingsStore.getAiSettings(),
      hasApiKey: hasKey,
      maskedApiKey: this.secretStore.getMaskedApiKey(),
      encryptionAvailable: this.secretStore.isEncryptionAvailable(),
      connectionStatus: hasKey
        ? this.connectionStatus === 'not_configured'
          ? 'connected'
          : this.connectionStatus
        : this.secretStore.didDecryptionFail()
        ? 'error'
        : 'not_configured',
      lastConnectionError: this.lastConnectionError,
      lastCheckedAt: this.lastCheckedAt,
      availableModels: this.availableModels,
    };
  }

  public saveApiKey(rawKey: string): { ok: boolean; error?: string; status: AiConfigStatus } {
    const res = this.secretStore.setApiKey(rawKey);
    if (res.ok) {
      this.connectionStatus = 'connected';
      this.lastConnectionError = undefined;
    }
    const status = this.getConfigStatus();
    this.listeners.onConfigUpdated(status);
    return { ok: res.ok, error: res.error, status };
  }

  public deleteApiKey(): AiConfigStatus {
    this.secretStore.deleteApiKey();
    this.connectionStatus = 'not_configured';
    this.lastConnectionError = undefined;
    this.lastCheckedAt = undefined;
    const status = this.getConfigStatus();
    this.listeners.onConfigUpdated(status);
    return status;
  }

  public updateAiSettings(patch: Partial<AiSettings>): AiConfigStatus {
    this.settingsStore.updateAiSettings(patch);
    const status = this.getConfigStatus();
    this.listeners.onConfigUpdated(status);
    return status;
  }

  public async listAvailableModels(apiKeyOverride?: string): Promise<FetchModelsResult> {
    const apiKey = apiKeyOverride?.trim() || this.secretStore.getApiKey() || '';
    const result = await this.provider.listModels(apiKey);
    if (result.ok && result.models.length > 0) {
      this.availableModels = result.models;

      // If current configured model is NOT in the live Google model list, auto-switch to best recommended Flash model!
      const currentModel = this.settingsStore.getAiSettings().model;
      const existsInLiveList = result.models.some((m) => m.id === currentModel);
      if (!existsInLiveList && result.recommendedModel) {
        this.settingsStore.updateAiSettings({ model: result.recommendedModel });
      }

      this.listeners.onConfigUpdated(this.getConfigStatus());
    }
    return result;
  }

  public async testConnection(override?: {
    apiKey?: string;
    model?: string;
  }): Promise<TestConnectionResult> {
    const settings = this.settingsStore.getAiSettings();
    const apiKey = override?.apiKey?.trim() || this.secretStore.getApiKey() || '';
    let model = override?.model?.trim() || settings.model;

    let result = await this.provider.testConnection(
      apiKey,
      model,
      Math.min(15_000, settings.timeoutMs)
    );

    // If the model returned 404 MODEL_UNAVAILABLE, auto-fetch the live available models for this API key and retry with the best active Flash model!
    if (!result.ok && result.errorCode === 'MODEL_UNAVAILABLE') {
      const liveList = await this.listAvailableModels(apiKey);
      if (liveList.ok && liveList.recommendedModel && liveList.recommendedModel !== model) {
        model = liveList.recommendedModel;
        this.settingsStore.updateAiSettings({ model });
        const retryResult = await this.provider.testConnection(
          apiKey,
          model,
          Math.min(15_000, settings.timeoutMs)
        );
        if (retryResult.ok) {
          result = {
            ...retryResult,
            message: `Tự động chuyển sang mô hình khả dụng "${model}" · ${retryResult.message}`,
          };
        } else {
          result = retryResult;
        }
      }
    }

    // Only update persisted status badge if testing the saved key or matching key
    if (!override?.apiKey || override.apiKey.trim() === this.secretStore.getApiKey()) {
      this.lastCheckedAt = Date.now();
      if (result.ok) {
        this.connectionStatus = 'connected';
        this.lastConnectionError = undefined;
      } else {
        this.connectionStatus = result.errorCode === 'NO_API_KEY' ? 'not_configured' : 'error';
        this.lastConnectionError = result.message;
      }
      this.listeners.onConfigUpdated(this.getConfigStatus());
    }

    return result;
  }

  public getSnapshot(): AiRequestSnapshot {
    return { ...this.snapshot };
  }

  public isBusy(): boolean {
    return this.snapshot.state === 'capturing' || this.snapshot.state === 'processing';
  }

  /**
   * Full workflow triggered by F8 / M4 (fullscreen) or Shift+F8 / M5 (region):
   * Capture -> Validate -> Send to Gemini -> Validate JSON -> Emit result.
   */
  public async runCaptureAndAnalyze(mode: CaptureMode): Promise<AiRequestSnapshot> {
    // Version 1.0 rule: strictly prioritize 1 active AI request at a time
    if (this.isBusy()) {
      return this.getSnapshot();
    }

    const requestId = ++this.requestCounter;
    const startedAt = Date.now();

    this.updateSnapshot({
      requestId,
      state: 'capturing',
      stageText:
        mode === 'fullscreen' ? 'Đang chụp toàn màn hình...' : 'Đang chờ chọn vùng chụp...',
      captureMode: mode,
      model: this.settingsStore.getAiSettings().model,
      canRetry: false,
      startedAt,
    });

    const captureOutcome: CaptureOutcome =
      mode === 'fullscreen'
        ? await this.captureService.captureFullScreen()
        : await this.captureService.captureRegion();

    // Reject stale update if user cancelled during capture
    if (this.snapshot.requestId !== requestId || this.snapshot.state === 'cancelled') {
      return this.getSnapshot();
    }

    if (!captureOutcome.ok) {
      if (captureOutcome.cancelled) {
        return this.updateSnapshot({
          requestId,
          state: 'cancelled',
          stageText: 'Đã huỷ chọn vùng chụp.',
          captureMode: mode,
          canRetry: false,
          startedAt,
          completedAt: Date.now(),
        });
      }

      return this.updateSnapshot({
        requestId,
        state: 'error',
        stageText: 'Chụp màn hình thất bại.',
        captureMode: mode,
        error: {
          code: 'UNKNOWN_ERROR',
          message: captureOutcome.error,
          retryable: false,
        },
        canRetry: false,
        startedAt,
        completedAt: Date.now(),
      });
    }

    return this.analyzeCaptureResult(captureOutcome, requestId, startedAt);
  }

  public async analyzeLastCapture(): Promise<AiRequestSnapshot> {
    if (this.isBusy()) {
      return this.getSnapshot();
    }

    const capture = this.captureService.getLastCapture() ?? this.lastSubmittedCapture;
    if (!capture) {
      return this.updateSnapshot({
        requestId: ++this.requestCounter,
        state: 'error',
        stageText: 'Chưa có ảnh chụp nào để phân tích.',
        error: {
          code: 'UNKNOWN_ERROR',
          message: 'Hãy chụp màn hình (F8 / M4 hoặc Shift+F8 / M5) trước khi phân tích.',
          retryable: false,
        },
        canRetry: false,
        completedAt: Date.now(),
      });
    }

    const requestId = ++this.requestCounter;
    return this.analyzeCaptureResult(capture, requestId, Date.now());
  }

  public async retryLastRequest(): Promise<AiRequestSnapshot> {
    if (this.isBusy() || !this.lastSubmittedCapture) {
      return this.getSnapshot();
    }
    const requestId = ++this.requestCounter;
    return this.analyzeCaptureResult(this.lastSubmittedCapture, requestId, Date.now());
  }

  public async cancelActiveRequest(): Promise<AiRequestSnapshot> {
    if (this.captureService.isSelectionActive()) {
      await this.captureService.cancelActiveSelection();
    }

    if (this.activeAbortController) {
      this.activeAbortController.abort();
      this.activeAbortController = null;
    }

    if (this.isBusy()) {
      return this.updateSnapshot({
        ...this.snapshot,
        state: 'cancelled',
        stageText: 'Đã huỷ yêu cầu phân tích AI.',
        canRetry: Boolean(this.lastSubmittedCapture),
        completedAt: Date.now(),
      });
    }

    return this.getSnapshot();
  }

  private async analyzeCaptureResult(
    capture: CaptureResult,
    requestId: number,
    startedAt: number
  ): Promise<AiRequestSnapshot> {
    this.lastSubmittedCapture = capture;

    const apiKey = this.secretStore.getApiKey();
    const settings = this.settingsStore.getAiSettings();

    if (!apiKey) {
      return this.updateSnapshot({
        requestId,
        state: 'error',
        stageText: 'Chưa cấu hình Gemini API Key.',
        captureMode: capture.metadata.mode,
        model: settings.model,
        error: {
          code: 'NO_API_KEY',
          message:
            'Bạn chưa thiết lập Gemini API Key. Hãy mở mục "Cấu hình AI" để nhập API Key của riêng bạn.',
          retryable: false,
        },
        canRetry: true,
        startedAt,
        completedAt: Date.now(),
      });
    }

    const abortController = new AbortController();
    this.activeAbortController = abortController;

    this.updateSnapshot({
      requestId,
      state: 'processing',
      stageText: `Đang gửi ảnh tới ${settings.model} và phân tích câu hỏi...`,
      captureMode: capture.metadata.mode,
      model: settings.model,
      canRetry: false,
      startedAt,
    });

    const outcome = await this.provider.analyzeImage({
      apiKey,
      model: settings.model,
      imageBase64: capture.base64,
      mimeType: capture.metadata.mimeType,
      timeoutMs: settings.timeoutMs,
      signal: abortController.signal,
    });

    if (this.activeAbortController === abortController) {
      this.activeAbortController = null;
    }

    // Critical guard: prevent outdated or cancelled response from replacing newer state
    if (this.snapshot.requestId !== requestId || this.snapshot.state === 'cancelled') {
      return this.getSnapshot();
    }

    const completedAt = Date.now();
    const durationMs = Math.max(1, completedAt - startedAt);

    if (!outcome.ok) {
      if (outcome.error.code === 'CANCELLED') {
        return this.updateSnapshot({
          requestId,
          state: 'cancelled',
          stageText: 'Đã huỷ yêu cầu phân tích AI.',
          captureMode: capture.metadata.mode,
          model: settings.model,
          canRetry: true,
          startedAt,
          completedAt,
          durationMs,
        });
      }

      if (outcome.error.code === 'INVALID_API_KEY' || outcome.error.code === 'MODEL_UNAVAILABLE') {
        this.connectionStatus = 'error';
        this.lastConnectionError = outcome.error.message;
        this.listeners.onConfigUpdated(this.getConfigStatus());
      }

      return this.updateSnapshot({
        requestId,
        state: 'error',
        stageText: 'Phân tích AI gặp lỗi.',
        captureMode: capture.metadata.mode,
        model: settings.model,
        error: outcome.error,
        canRetry: outcome.error.retryable,
        startedAt,
        completedAt,
        durationMs,
      });
    }

    this.connectionStatus = 'connected';
    this.lastConnectionError = undefined;
    this.listeners.onConfigUpdated(this.getConfigStatus());

    return this.updateSnapshot({
      requestId,
      state: 'success',
      stageText: outcome.data.success
        ? 'Đã phân tích câu hỏi thành công.'
        : 'Không nhận diện được câu hỏi rõ ràng trong ảnh.',
      captureMode: capture.metadata.mode,
      model: settings.model,
      result: outcome.data,
      canRetry: true,
      startedAt,
      completedAt,
      durationMs,
    });
  }

  private updateSnapshot(next: AiRequestSnapshot): AiRequestSnapshot {
    this.snapshot = next;
    this.listeners.onRequestUpdated({ ...next });
    return { ...next };
  }

  public dispose(): void {
    if (this.activeAbortController) {
      this.activeAbortController.abort();
      this.activeAbortController = null;
    }
  }
}
