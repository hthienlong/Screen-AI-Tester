import {
  AI_PROVIDER_META,
  CLAUDE_MODEL_OPTIONS,
  CUSTOM_MODEL_OPTIONS,
  GEMINI_DEEP_CHAIN,
  GEMINI_EXCLUDED_FALLBACK_MODELS,
  GEMINI_FAST_CHAIN,
  GEMINI_MODEL_OPTIONS,
} from '../../shared/constants/defaults';
import type {
  AiAnalysisMode,
  AiConfigStatus,
  AiProviderId,
  AiRequestSnapshot,
  AiSettings,
  FetchModelsResult,
  GeminiModelOption,
  QuotaSnapshot,
  TestConnectionResult,
} from '../../shared/types/ai';
import type { ApiConnectionStatus } from '../../shared/types/app';
import type { CaptureMode, CaptureOutcome, CaptureResult } from '../../shared/types/capture';
import { CaptureService, type CaptureEncodeOverride } from '../capture/captureService';
import { SecretStore } from '../settings/secretStore';
import { SettingsStore } from '../settings/settingsStore';
import type { IAIProvider } from './aiProvider';
import { QuotaTracker, canonicalizeQuotaModelId } from './quotaTracker';

export interface RequestManagerListeners {
  onRequestUpdated: (snapshot: AiRequestSnapshot) => void;
  onConfigUpdated: (status: AiConfigStatus) => void;
  onQuotaUpdated?: (quota: QuotaSnapshot) => void;
}

type ProviderInput = IAIProvider | Partial<Record<AiProviderId, IAIProvider>>;

function isProviderMap(input: ProviderInput): input is Partial<Record<AiProviderId, IAIProvider>> {
  return typeof (input as IAIProvider).analyzeImage !== 'function';
}

function normalizeProviderId(raw: unknown): AiProviderId {
  if (raw === 'claude') return 'claude';
  if (raw === 'custom') return 'custom';
  return 'gemini';
}

function shortModelName(modelId: string): string {
  return modelId.replace(/^gemini-/i, '');
}

/**
 * Coordinates Capture -> AI Provider (Gemini Fast/Deep Chains, Claude, OpenAI Proxy) -> Result
 * with strict single-active-request management, real socket abort cancellation, local IANA
 * Pacific quota tracking, and instant fallback across 429 RPM / 429 RPD / 5xx / timeout / network errors.
 */
export class RequestManager {
  private readonly providers: Record<AiProviderId, IAIProvider>;
  private readonly quotaTracker: QuotaTracker;
  private requestCounter = 0;
  private activeAbortController: AbortController | null = null;
  private lastSubmittedCapture: CaptureResult | null = null;
  private lastAnalysisMode: AiAnalysisMode = 'fast';

  private connectionStatusByProvider: Record<AiProviderId, ApiConnectionStatus> = {
    gemini: 'not_configured',
    claude: 'not_configured',
    custom: 'not_configured',
  };
  private lastConnectionErrorByProvider: Partial<Record<AiProviderId, string>> = {};
  private lastCheckedAtByProvider: Partial<Record<AiProviderId, number>> = {};

  private availableModelsByProvider: Record<AiProviderId, GeminiModelOption[]> = {
    gemini: [...GEMINI_MODEL_OPTIONS],
    claude: [...CLAUDE_MODEL_OPTIONS],
    custom: [...CUSTOM_MODEL_OPTIONS],
  };
  private hasFetchedLiveModelsByProvider: Record<AiProviderId, boolean> = {
    gemini: false,
    claude: false,
    custom: false,
  };
  /** Temporary per-model cooldown (ms epoch) for non-Gemini providers or retired 404 models */
  private readonly modelCooldownUntil = new Map<string, number>();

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
    providerOrMap: ProviderInput,
    private readonly listeners: RequestManagerListeners,
    quotaTracker?: QuotaTracker
  ) {
    if (isProviderMap(providerOrMap)) {
      const fallback = providerOrMap.gemini ?? providerOrMap.claude ?? providerOrMap.custom;
      if (!fallback) {
        throw new Error('RequestManager requires at least one AI provider.');
      }
      this.providers = {
        gemini: providerOrMap.gemini ?? fallback,
        claude: providerOrMap.claude ?? fallback,
        custom: providerOrMap.custom ?? fallback,
      };
    } else {
      this.providers = {
        gemini: providerOrMap,
        claude: providerOrMap,
        custom: providerOrMap,
      };
    }

    this.quotaTracker =
      quotaTracker ??
      new QuotaTracker(undefined, (snap) => {
        this.listeners.onQuotaUpdated?.(snap);
      });

    // Hydrate cached model lists immediately from persisted settings so startup dropdown has full models at 0ms
    const cached = this.settingsStore.getAiSettings().cachedModels;
    for (const pid of ['gemini', 'claude', 'custom'] as AiProviderId[]) {
      if (cached?.[pid] && cached[pid]!.length > 0) {
        this.availableModelsByProvider[pid] = [...cached[pid]!];
      }
      if (this.secretStore.hasApiKey(pid)) {
        this.connectionStatusByProvider[pid] = 'connected';
      } else if (this.secretStore.didDecryptionFail()) {
        this.connectionStatusByProvider[pid] = 'error';
        this.lastConnectionErrorByProvider[pid] =
          'Không thể giải mã API Key đã lưu (có thể bản Portable vừa chuyển sang máy khác). Hãy nhập lại API Key.';
      }
    }
  }

  public getQuotaSnapshot(): QuotaSnapshot {
    return this.quotaTracker.getSnapshot();
  }

  public updateQuotaModel(
    modelId: string,
    patch: { usedToday?: number; dailyLimit?: number; clearLock?: boolean }
  ): QuotaSnapshot {
    return this.quotaTracker.updateModelQuota(modelId, patch);
  }

  public resetAllQuota(): QuotaSnapshot {
    return this.quotaTracker.resetAll();
  }

  private getActiveProviderId(): AiProviderId {
    return normalizeProviderId(this.settingsStore.getAiSettings().provider);
  }

  private getProvider(providerId: AiProviderId): IAIProvider {
    return this.providers[providerId] ?? this.providers.gemini;
  }

  private getBaseUrlForProvider(providerId: AiProviderId): string | undefined {
    const settings = this.settingsStore.getAiSettings();
    if (providerId === 'custom') return settings.customBaseUrl;
    if (providerId === 'claude') return settings.claudeBaseUrl || undefined;
    return undefined;
  }

  public getConfigStatus(): AiConfigStatus {
    const settings = this.settingsStore.getAiSettings();
    const pid = normalizeProviderId(settings.provider);
    const hasKey = this.secretStore.hasApiKey(pid);
    const currentStatus = this.connectionStatusByProvider[pid];

    return {
      settings,
      hasApiKey: hasKey,
      maskedApiKey: this.secretStore.getMaskedApiKey(pid),
      providerKeyStatus: {
        gemini: {
          hasApiKey: this.secretStore.hasApiKey('gemini'),
          maskedApiKey: this.secretStore.getMaskedApiKey('gemini'),
        },
        claude: {
          hasApiKey: this.secretStore.hasApiKey('claude'),
          maskedApiKey: this.secretStore.getMaskedApiKey('claude'),
        },
        custom: {
          hasApiKey: this.secretStore.hasApiKey('custom'),
          maskedApiKey: this.secretStore.getMaskedApiKey('custom'),
        },
      },
      encryptionAvailable: this.secretStore.isEncryptionAvailable(),
      connectionStatus: hasKey
        ? currentStatus === 'not_configured'
          ? 'connected'
          : currentStatus
        : this.secretStore.didDecryptionFail()
        ? 'error'
        : 'not_configured',
      lastConnectionError: this.lastConnectionErrorByProvider[pid],
      lastCheckedAt: this.lastCheckedAtByProvider[pid],
      availableModels: this.availableModelsByProvider[pid],
    };
  }

  public async refreshActiveModelsSilently(): Promise<void> {
    const pid = this.getActiveProviderId();
    if (!this.secretStore.hasApiKey(pid)) return;
    try {
      await this.listAvailableModels(undefined, { preserveCurrentModel: true });
    } catch {
      // Silent startup refresh — ignore offline/transient errors
    }
  }

  public saveApiKey(
    rawKey: string,
    providerOverride?: AiProviderId
  ): { ok: boolean; error?: string; status: AiConfigStatus } {
    const pid = providerOverride ?? this.getActiveProviderId();
    const res = this.secretStore.setApiKey(rawKey, pid);
    if (res.ok) {
      this.connectionStatusByProvider[pid] = 'connected';
      this.lastConnectionErrorByProvider[pid] = undefined;
    }
    const status = this.getConfigStatus();
    this.listeners.onConfigUpdated(status);
    return { ok: res.ok, error: res.error, status };
  }

  public deleteApiKey(providerOverride?: AiProviderId): AiConfigStatus {
    const pid = providerOverride ?? this.getActiveProviderId();
    this.secretStore.deleteApiKey(pid);
    this.connectionStatusByProvider[pid] = 'not_configured';
    this.lastConnectionErrorByProvider[pid] = undefined;
    this.lastCheckedAtByProvider[pid] = undefined;
    this.hasFetchedLiveModelsByProvider[pid] = false;
    const status = this.getConfigStatus();
    this.listeners.onConfigUpdated(status);
    return status;
  }

  public updateAiSettings(patch: Partial<AiSettings>): AiConfigStatus {
    const prev = this.settingsStore.getAiSettings();
    const next = this.settingsStore.updateAiSettings(patch);
    const nextPid = normalizeProviderId(next.provider);

    if (
      (patch.customBaseUrl !== undefined && patch.customBaseUrl !== prev.customBaseUrl) ||
      (patch.claudeBaseUrl !== undefined && patch.claudeBaseUrl !== prev.claudeBaseUrl)
    ) {
      this.hasFetchedLiveModelsByProvider[nextPid] = false;
    }

    const status = this.getConfigStatus();
    this.listeners.onConfigUpdated(status);

    if (
      patch.provider &&
      patch.provider !== prev.provider &&
      this.secretStore.hasApiKey(nextPid) &&
      !this.hasFetchedLiveModelsByProvider[nextPid]
    ) {
      void this.refreshActiveModelsSilently();
    }

    return status;
  }

  private resolveModelForMode(
    settings: AiSettings,
    pid: AiProviderId,
    mode: AiAnalysisMode
  ): string {
    if (mode === 'fast') {
      return (
        settings.fastModel?.trim() ||
        settings.providerModeModels?.[pid]?.fast?.trim() ||
        ''
      );
    }
    return (
      settings.deepModel?.trim() ||
      settings.providerModeModels?.[pid]?.deep?.trim() ||
      ''
    );
  }

  public async listAvailableModels(
    apiKeyOverride?: string,
    options?: { preserveCurrentModel?: boolean }
  ): Promise<FetchModelsResult> {
    const pid = this.getActiveProviderId();
    const provider = this.getProvider(pid);
    const apiKey = apiKeyOverride?.trim() || this.secretStore.getApiKey(pid) || '';
    const baseUrl = this.getBaseUrlForProvider(pid);

    const result = await provider.listModels(apiKey, baseUrl);
    if (result.ok && result.models.length > 0) {
      this.availableModelsByProvider[pid] = result.models;
      this.hasFetchedLiveModelsByProvider[pid] = true;

      const currentSettings = this.settingsStore.getAiSettings();
      const settingsPatch: Partial<AiSettings> = {
        cachedModels: { [pid]: result.models.slice(0, 150) },
      };

      // Only populate default model if user hasn't configured any model yet;
      // never overwrite a custom model (e.g. gemini-3.8-flash on a proxy) just because it isn't listed.
      if (!options?.preserveCurrentModel && !currentSettings.model.trim() && result.recommendedModel) {
        settingsPatch.model = result.recommendedModel;
      }

      this.settingsStore.updateAiSettings(settingsPatch);
      this.listeners.onConfigUpdated(this.getConfigStatus());
    }
    return result;
  }

  public async testConnection(override?: {
    apiKey?: string;
    model?: string;
    strictModel?: boolean;
  }): Promise<TestConnectionResult> {
    const settings = this.settingsStore.getAiSettings();
    const pid = normalizeProviderId(settings.provider);
    const provider = this.getProvider(pid);
    const providerMeta = AI_PROVIDER_META[pid];
    const baseUrl = this.getBaseUrlForProvider(pid);

    const apiKey = override?.apiKey?.trim() || this.secretStore.getApiKey(pid) || '';
    const originalModel = override?.model?.trim() || settings.model;
    const testTimeoutMs =
      settings.timeoutMs > 0 ? Math.min(20_000, settings.timeoutMs) : 20_000;

    let result = await provider.testConnection(apiKey, originalModel, testTimeoutMs, baseUrl);

    const autoFallback = settings.autoModelFallback !== false;
    const allowFallback = !override?.strictModel && autoFallback;
    const shouldTryFallback =
      allowFallback &&
      !result.ok &&
      (result.errorCode === 'MODEL_UNAVAILABLE' ||
        result.errorCode === 'SERVICE_OVERLOADED' ||
        result.errorCode === 'QUOTA_EXCEEDED' ||
        result.errorCode === 'RATE_LIMIT' ||
        result.errorCode === 'TIMEOUT');

    if (shouldTryFallback) {
      const originalErrCode = result.errorCode;
      const originalErrMsg = result.message;
      const liveList = await this.listAvailableModels(apiKey, { preserveCurrentModel: true });

      if (liveList.ok && liveList.models.length > 0) {
        const tried = new Set<string>([originalModel.toLowerCase()]);
        const candidates: string[] = [];

        if (liveList.recommendedModel && !tried.has(liveList.recommendedModel.toLowerCase())) {
          candidates.push(liveList.recommendedModel);
        }
        for (const m of liveList.models) {
          const lower = m.id.toLowerCase();
          if (
            !tried.has(lower) &&
            !GEMINI_EXCLUDED_FALLBACK_MODELS.has(lower) &&
            !candidates.some((c) => c.toLowerCase() === lower)
          ) {
            candidates.push(m.id);
          }
          if (candidates.length >= 2) break;
        }

        let backupSucceeded = false;
        for (const backupModel of candidates) {
          const retryResult = await provider.testConnection(
            apiKey,
            backupModel,
            testTimeoutMs,
            baseUrl
          );
          if (retryResult.ok) {
            backupSucceeded = true;
            if (originalErrCode === 'MODEL_UNAVAILABLE') {
              if (!override?.model) {
                this.settingsStore.updateAiSettings({ model: backupModel });
              }
              result = {
                ...retryResult,
                message: `Mô hình "${originalModel}" không khả dụng (${originalErrMsg}). Tự động chuyển sang mô hình khả dụng "${backupModel}" · ${retryResult.message}`,
              };
            } else {
              result = {
                ...retryResult,
                message: `API Key ${providerMeta.shortName} hợp lệ! Mô hình "${originalModel}" đang tạm bận (${originalErrCode}), đã kết nối thành công qua mô hình dự phòng "${backupModel}" (${retryResult.latencyMs} ms).`,
              };
            }
            break;
          }
        }

        if (
          !backupSucceeded &&
          (originalErrCode === 'SERVICE_OVERLOADED' ||
            originalErrCode === 'QUOTA_EXCEEDED' ||
            originalErrCode === 'RATE_LIMIT' ||
            originalErrCode === 'TIMEOUT')
        ) {
          result = {
            ok: true,
            model: originalModel,
            latencyMs: result.latencyMs,
            message: `API Key ${providerMeta.shortName} hợp lệ (đã xác thực và tìm thấy ${liveList.models.length} mô hình), nhưng máy chủ tạo nội dung đang quá tải tạm thời. Bạn có thể dùng bình thường sau vài giây.`,
          };
        }
      }
    } else if (result.ok && !this.hasFetchedLiveModelsByProvider[pid]) {
      await this.listAvailableModels(apiKey, { preserveCurrentModel: true });
    }

    if (!override?.apiKey || override.apiKey.trim() === this.secretStore.getApiKey(pid)) {
      this.lastCheckedAtByProvider[pid] = Date.now();
      if (result.ok) {
        this.connectionStatusByProvider[pid] = 'connected';
        this.lastConnectionErrorByProvider[pid] = undefined;
      } else {
        this.connectionStatusByProvider[pid] =
          result.errorCode === 'NO_API_KEY' ? 'not_configured' : 'error';
        this.lastConnectionErrorByProvider[pid] = result.message;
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
   * Captures screen (fullscreen or region) and runs AI analysis in either 'fast' or 'deep' mode.
   */
  public async runCaptureAndAnalyze(
    mode: CaptureMode,
    analysisMode?: AiAnalysisMode
  ): Promise<AiRequestSnapshot> {
    if (this.isBusy()) {
      return this.getSnapshot();
    }

    const settings = this.settingsStore.getAiSettings();
    const resolvedAnalysisMode: AiAnalysisMode =
      analysisMode ??
      (mode === 'region' ? settings.regionAnalysisMode ?? 'deep' : 'fast');
    this.lastAnalysisMode = resolvedAnalysisMode;

    const requestId = ++this.requestCounter;
    const startedAt = Date.now();
    const modeLabel = resolvedAnalysisMode === 'fast' ? 'Nhanh' : 'Sâu';

    this.updateSnapshot({
      requestId,
      state: 'capturing',
      stageText:
        mode === 'fullscreen'
          ? `Đang chụp toàn màn hình (${modeLabel})...`
          : `Đang chờ chọn vùng chụp (${modeLabel})...`,
      captureMode: mode,
      analysisMode: resolvedAnalysisMode,
      model: settings.model,
      canRetry: false,
      startedAt,
    });

    // Optimize screenshot compression per analysis mode to cut upload + vision latency significantly
    const encodeOverride: CaptureEncodeOverride =
      resolvedAnalysisMode === 'fast'
        ? { maxEdgePx: 1440, jpegQuality: 78 }
        : { maxEdgePx: 1600, jpegQuality: 84 };

    const captureOutcome: CaptureOutcome =
      mode === 'fullscreen'
        ? await this.captureService.captureFullScreen(encodeOverride)
        : await this.captureService.captureRegion(encodeOverride);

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
          analysisMode: resolvedAnalysisMode,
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
        analysisMode: resolvedAnalysisMode,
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

    return this.analyzeCaptureResult(captureOutcome, requestId, startedAt, resolvedAnalysisMode);
  }

  public async analyzeLastCapture(analysisMode?: AiAnalysisMode): Promise<AiRequestSnapshot> {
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
          message: 'Hãy chụp màn hình (F8 / Alt+F8 / Shift+F8) trước khi phân tích.',
          retryable: false,
        },
        canRetry: false,
        completedAt: Date.now(),
      });
    }

    const mode = analysisMode ?? this.lastAnalysisMode;
    this.lastAnalysisMode = mode;
    const requestId = ++this.requestCounter;
    return this.analyzeCaptureResult(capture, requestId, Date.now(), mode);
  }

  public async retryLastRequest(): Promise<AiRequestSnapshot> {
    if (this.isBusy() || !this.lastSubmittedCapture) {
      return this.getSnapshot();
    }
    const requestId = ++this.requestCounter;
    return this.analyzeCaptureResult(
      this.lastSubmittedCapture,
      requestId,
      Date.now(),
      this.lastAnalysisMode
    );
  }

  public async cancelActiveRequest(): Promise<AiRequestSnapshot> {
    // Bump requestCounter immediately so any in-flight late completion is strictly ignored
    this.requestCounter += 1;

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
        requestId: this.requestCounter,
        state: 'cancelled',
        stageText: 'Đã huỷ yêu cầu phân tích AI.',
        canRetry: Boolean(this.lastSubmittedCapture),
        completedAt: Date.now(),
      });
    }

    return this.getSnapshot();
  }

  /**
   * Builds the ordered model chain for the active provider & analysis mode.
   * For Gemini: uses strict Fast (3.5-flash-lite -> 3.1-flash-lite) and Deep
   * (3.8 -> 3.7 -> 3.6 Flash -> 3.5-flash-lite -> 3.1-flash-lite) chains,
   * strictly excluding gemini-3.5-flash (redirected to 3.6-flash) and skipping exhausted/cooled-down models.
   */
  private buildGeminiCandidateChain(
    analysisMode: AiAnalysisMode,
    autoFallback: boolean,
    configuredModel: string,
    preferredModeModel?: string
  ): {
    orderedCandidates: string[];
    skippedPrimaryReason?: string;
    primaryIntended: string;
    allDailyExhausted: boolean;
  } {
    const baseChain = analysisMode === 'fast' ? [...GEMINI_FAST_CHAIN] : [...GEMINI_DEEP_CHAIN];

    // If autoFallback is disabled, respect the user's manually configured model directly
    if (!autoFallback) {
      const normalized = canonicalizeQuotaModelId(preferredModeModel || configuredModel);
      return {
        orderedCandidates: [normalized],
        primaryIntended: normalized,
        allDailyExhausted: false,
      };
    }

    const liveIds = this.availableModelsByProvider.gemini
      .map((m) => m.id)
      .filter((id) => !GEMINI_EXCLUDED_FALLBACK_MODELS.has(id.toLowerCase()));

    const fullPriority: string[] = [];
    const seen = new Set<string>();
    const addUnique = (id: string) => {
      const lower = id.trim().toLowerCase();
      if (!lower || GEMINI_EXCLUDED_FALLBACK_MODELS.has(lower) || seen.has(lower)) return;
      seen.add(lower);
      fullPriority.push(id.trim());
    };

    // Put user's explicit Fast/Deep model first when configured, then default Fast/Deep chain
    if (preferredModeModel && preferredModeModel.trim()) {
      addUnique(canonicalizeQuotaModelId(preferredModeModel));
    }
    for (const m of baseChain) addUnique(m);
    // Append any extra live Flash-Lite / Flash backups at the tail (excluding gemini-3.5-flash)
    for (const m of liveIds) {
      if (analysisMode === 'fast' && !m.toLowerCase().includes('flash-lite')) continue;
      if (m.toLowerCase().includes('flash')) addUnique(m);
    }

    const primaryIntended = fullPriority[0] ?? configuredModel;
    const readyList: string[] = [];
    const cooldownList: string[] = [];
    const exhaustedList: string[] = [];

    for (const m of fullPriority) {
      if (this.isRetiredOrCoolingDownLocal('gemini', m)) {
        continue;
      }
      const st = this.quotaTracker.getModelState(m);
      if (st === 'ready') readyList.push(m);
      else if (st === 'cooldown') cooldownList.push(m);
      else exhaustedList.push(m);
    }

    let skippedPrimaryReason: string | undefined;
    const primaryState = this.quotaTracker.getModelState(primaryIntended);
    if (primaryState === 'exhausted') {
      skippedPrimaryReason = `${shortModelName(primaryIntended)} đã hết lượt ngày`;
    } else if (primaryState === 'cooldown') {
      skippedPrimaryReason = `${shortModelName(primaryIntended)} đang tạm nghỉ`;
    }

    if (readyList.length > 0) {
      return {
        orderedCandidates: readyList,
        skippedPrimaryReason,
        primaryIntended,
        allDailyExhausted: false,
      };
    }

    // If none are strictly ready, try temporary cooldown models before giving up
    if (cooldownList.length > 0) {
      return {
        orderedCandidates: cooldownList,
        skippedPrimaryReason,
        primaryIntended,
        allDailyExhausted: false,
      };
    }

    return {
      orderedCandidates: [],
      skippedPrimaryReason,
      primaryIntended,
      allDailyExhausted: exhaustedList.length > 0,
    };
  }

  private async analyzeCaptureResult(
    capture: CaptureResult,
    requestId: number,
    startedAt: number,
    analysisMode: AiAnalysisMode
  ): Promise<AiRequestSnapshot> {
    this.lastSubmittedCapture = capture;

    const settings = this.settingsStore.getAiSettings();
    const pid = normalizeProviderId(settings.provider);
    const provider = this.getProvider(pid);
    const providerMeta = AI_PROVIDER_META[pid];
    const baseUrl = this.getBaseUrlForProvider(pid);
    const apiKey = this.secretStore.getApiKey(pid);
    const modeLabel = analysisMode === 'fast' ? 'Nhanh' : 'Sâu';

    if (!apiKey) {
      return this.updateSnapshot({
        requestId,
        state: 'error',
        stageText: `Chưa cấu hình ${providerMeta.name} API Key.`,
        captureMode: capture.metadata.mode,
        analysisMode,
        model: settings.model,
        error: {
          code: 'NO_API_KEY',
          message: `Bạn chưa thiết lập ${providerMeta.name} API Key. Hãy mở mục "Cấu hình AI" để nhập API Key của bạn.`,
          retryable: false,
        },
        canRetry: true,
        startedAt,
        completedAt: Date.now(),
      });
    }

    const abortController = new AbortController();
    this.activeAbortController = abortController;

    const autoFallback = settings.autoModelFallback !== false;
    const preferredModeModel = this.resolveModelForMode(settings, pid, analysisMode);
    const triedModels = new Set<string>();
    let candidateQueue: string[] = [];
    let fallbackNotice: string | undefined;

    if (pid === 'gemini') {
      const plan = this.buildGeminiCandidateChain(
        analysisMode,
        autoFallback,
        settings.model,
        preferredModeModel || undefined
      );
      if (plan.allDailyExhausted && plan.orderedCandidates.length === 0) {
        this.activeAbortController = null;
        const quotaSnap = this.quotaTracker.getSnapshot();
        const resetLocal = new Date(quotaSnap.nextResetAtMs).toLocaleTimeString('vi-VN', {
          hour: '2-digit',
          minute: '2-digit',
        });
        return this.updateSnapshot({
          requestId,
          state: 'error',
          stageText: 'Tất cả model trong chế độ này đã hết hạn mức ngày.',
          captureMode: capture.metadata.mode,
          analysisMode,
          model: plan.primaryIntended,
          error: {
            code: 'QUOTA_EXCEEDED',
            message: `Tất cả model Gemini của chế độ ${modeLabel} đã chạm hạn mức ngày (RPD). Bộ đếm sẽ tự reset lúc ${resetLocal} (00:00 America/Los_Angeles), hoặc bạn có thể mở khoá thủ công trong mục Cấu hình AI.`,
            retryable: false,
          },
          canRetry: false,
          startedAt,
          completedAt: Date.now(),
        });
      }

      candidateQueue = plan.orderedCandidates;
      if (
        plan.skippedPrimaryReason &&
        candidateQueue[0] &&
        candidateQueue[0].toLowerCase() !== plan.primaryIntended.toLowerCase()
      ) {
        fallbackNotice = `Bỏ qua ${plan.skippedPrimaryReason} → dùng ${shortModelName(
          candidateQueue[0]
        )}`;
      }
    } else {
      const targetModel = preferredModeModel || settings.model;
      const initial =
        autoFallback && this.isRetiredOrCoolingDownLocal(pid, targetModel)
          ? this.pickNextNonGeminiModel(pid, targetModel, triedModels, analysisMode) ?? targetModel
          : targetModel;
      candidateQueue = [initial];
    }

    let activeModel = candidateQueue[0] ?? settings.model;
    let outcome: Awaited<ReturnType<IAIProvider['analyzeImage']>> = {
      ok: false,
      error: {
        code: 'UNKNOWN_ERROR',
        message: 'Chưa thể thực hiện yêu cầu phân tích.',
        retryable: true,
      },
    };

    const maxAttempts = autoFallback ? (pid === 'gemini' ? 5 : 3) : 1;

    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      if (abortController.signal.aborted || this.snapshot.requestId !== requestId) break;

      triedModels.add(activeModel.toLowerCase());
      const quotaSummary = pid === 'gemini' ? this.quotaTracker.getModelUsage(activeModel) : undefined;

      this.updateSnapshot({
        requestId,
        state: 'processing',
        stageText:
          attempt === 0
            ? `[${modeLabel}] Đang phân tích bằng ${activeModel}...`
            : `[${modeLabel}] Đang chuyển dự phòng sang ${activeModel}...`,
        captureMode: capture.metadata.mode,
        analysisMode,
        model: activeModel,
        fallbackNotice,
        quotaSummary,
        canRetry: false,
        startedAt,
      });

      const currentOutcome = await provider.analyzeImage({
        apiKey,
        model: activeModel,
        baseUrl,
        analysisMode,
        imageBase64: capture.base64,
        mimeType: capture.metadata.mimeType,
        timeoutMs: settings.timeoutMs,
        signal: abortController.signal,
      });

      if (abortController.signal.aborted || this.snapshot.requestId !== requestId) {
        break;
      }

      if (currentOutcome.ok) {
        outcome = currentOutcome;
        this.modelCooldownUntil.delete(this.cooldownKey(pid, activeModel));
        if (pid === 'gemini') {
          this.quotaTracker.recordSuccess(activeModel);
        }
        break;
      }

      outcome = currentOutcome;
      const errCode = currentOutcome.error.code;

      // Classify RPM vs RPD vs 5xx/Timeout & persist lock/cooldown accurately
      if (pid === 'gemini') {
        if (errCode === 'QUOTA_EXCEEDED') {
          this.quotaTracker.markDailyExhausted(activeModel);
        } else if (errCode === 'RATE_LIMIT') {
          this.quotaTracker.markTemporaryCooldown(
            activeModel,
            35_000,
            'Chạm giới hạn phút (RPM)'
          );
        } else if (errCode === 'SERVICE_OVERLOADED') {
          this.quotaTracker.markTemporaryCooldown(
            activeModel,
            25_000,
            'Máy chủ quá tải (5xx)'
          );
        } else if (errCode === 'TIMEOUT' || errCode === 'NETWORK_ERROR') {
          this.quotaTracker.markTemporaryCooldown(
            activeModel,
            20_000,
            'Phản hồi chậm / Timeout'
          );
        } else if (errCode === 'MODEL_UNAVAILABLE') {
          this.markLocalCooldown(pid, activeModel, 3_600_000);
        }
      } else {
        if (errCode === 'QUOTA_EXCEEDED' || errCode === 'RATE_LIMIT') {
          this.markLocalCooldown(pid, activeModel, 60_000);
        } else if (errCode === 'SERVICE_OVERLOADED' || errCode === 'TIMEOUT') {
          this.markLocalCooldown(pid, activeModel, 30_000);
        } else if (errCode === 'MODEL_UNAVAILABLE') {
          this.markLocalCooldown(pid, activeModel, 3_600_000);
        }
      }

      // Trigger fallback only when autoFallback is enabled
      const isFallbackTrigger =
        autoFallback &&
        (errCode === 'MODEL_UNAVAILABLE' ||
          errCode === 'SERVICE_OVERLOADED' ||
          errCode === 'QUOTA_EXCEEDED' ||
          errCode === 'RATE_LIMIT' ||
          errCode === 'TIMEOUT' ||
          errCode === 'NETWORK_ERROR');

      if (!isFallbackTrigger || abortController.signal.aborted) {
        break;
      }

      if (!this.hasFetchedLiveModelsByProvider[pid] || errCode === 'MODEL_UNAVAILABLE') {
        await this.listAvailableModels(apiKey, { preserveCurrentModel: true });
      }

      // Pick next untried healthy model
      let nextModel: string | null = null;
      if (pid === 'gemini') {
        const refreshedPlan = this.buildGeminiCandidateChain(
          analysisMode,
          autoFallback,
          settings.model,
          preferredModeModel || undefined
        );
        nextModel =
          refreshedPlan.orderedCandidates.find((m) => !triedModels.has(m.toLowerCase())) ?? null;
      } else {
        nextModel = this.pickNextNonGeminiModel(pid, activeModel, triedModels, analysisMode);
      }

      if (!nextModel) {
        break;
      }

      const reasonTag =
        errCode === 'QUOTA_EXCEEDED'
          ? 'hết lượt ngày'
          : errCode === 'RATE_LIMIT'
          ? 'chạm RPM'
          : errCode === 'TIMEOUT'
          ? 'quá thời gian chờ'
          : errCode === 'MODEL_UNAVAILABLE'
          ? 'không khả dụng'
          : 'lỗi server';
      fallbackNotice = `Tự chuyển từ ${shortModelName(activeModel)} (${reasonTag}) → ${shortModelName(
        nextModel
      )}`;

      activeModel = nextModel;
    }

    if (this.activeAbortController === abortController) {
      this.activeAbortController = null;
    }

    if (this.snapshot.requestId !== requestId || this.snapshot.state === 'cancelled') {
      return this.getSnapshot();
    }

    const completedAt = Date.now();
    const durationMs = Math.max(1, completedAt - startedAt);
    const finalQuotaSummary =
      pid === 'gemini' ? this.quotaTracker.getModelUsage(activeModel) : undefined;

    if (!outcome.ok) {
      if (outcome.error.code === 'CANCELLED') {
        return this.updateSnapshot({
          requestId,
          state: 'cancelled',
          stageText: 'Đã huỷ yêu cầu phân tích AI.',
          captureMode: capture.metadata.mode,
          analysisMode,
          model: activeModel,
          fallbackNotice,
          quotaSummary: finalQuotaSummary,
          canRetry: true,
          startedAt,
          completedAt,
          durationMs,
        });
      }

      if (outcome.error.code === 'INVALID_API_KEY' || outcome.error.code === 'MODEL_UNAVAILABLE') {
        this.connectionStatusByProvider[pid] = 'error';
        this.lastConnectionErrorByProvider[pid] = outcome.error.message;
        this.listeners.onConfigUpdated(this.getConfigStatus());
      }

      const finalError =
        triedModels.size > 1 &&
        (outcome.error.code === 'QUOTA_EXCEEDED' ||
          outcome.error.code === 'RATE_LIMIT' ||
          outcome.error.code === 'SERVICE_OVERLOADED' ||
          outcome.error.code === 'TIMEOUT')
          ? {
              ...outcome.error,
              message: `Đã tự động thử ${triedModels.size} mô hình (${modeLabel}) nhưng đều đang chạm giới hạn / quá tải / quá thời gian. Vui lòng kiểm tra Quota hoặc thử lại sau vài giây.`,
            }
          : outcome.error;

      return this.updateSnapshot({
        requestId,
        state: 'error',
        stageText: 'Phân tích AI gặp lỗi.',
        captureMode: capture.metadata.mode,
        analysisMode,
        model: activeModel,
        fallbackNotice,
        quotaSummary: finalQuotaSummary,
        error: finalError,
        canRetry: finalError.retryable,
        startedAt,
        completedAt,
        durationMs,
      });
    }

    this.connectionStatusByProvider[pid] = 'connected';
    this.lastConnectionErrorByProvider[pid] = undefined;
    this.listeners.onConfigUpdated(this.getConfigStatus());

    return this.updateSnapshot({
      requestId,
      state: 'success',
      stageText: outcome.data.success
        ? 'Đã phân tích câu hỏi thành công.'
        : 'Không nhận diện được câu hỏi rõ ràng trong ảnh.',
      captureMode: capture.metadata.mode,
      analysisMode,
      model: activeModel,
      fallbackNotice,
      quotaSummary: finalQuotaSummary,
      result: outcome.data,
      canRetry: true,
      startedAt,
      completedAt,
      durationMs,
    });
  }

  private cooldownKey(providerId: AiProviderId, modelId: string): string {
    return `${providerId}:${modelId.toLowerCase()}`;
  }

  private markLocalCooldown(providerId: AiProviderId, modelId: string, durationMs: number): void {
    this.modelCooldownUntil.set(this.cooldownKey(providerId, modelId), Date.now() + durationMs);
  }

  private isRetiredOrCoolingDownLocal(providerId: AiProviderId, modelId: string): boolean {
    const key = this.cooldownKey(providerId, modelId);
    const until = this.modelCooldownUntil.get(key);
    if (!until) return false;
    if (Date.now() >= until) {
      this.modelCooldownUntil.delete(key);
      return false;
    }
    return true;
  }

  private pickNextNonGeminiModel(
    providerId: AiProviderId,
    currentModelId: string,
    triedModels: Set<string>,
    analysisMode: AiAnalysisMode = 'deep'
  ): string | null {
    const currentLower = currentModelId.toLowerCase();
    const candidates = this.availableModelsByProvider[providerId].filter((m) => {
      const lower = m.id.toLowerCase();
      return (
        lower !== currentLower &&
        !triedModels.has(lower) &&
        !this.isRetiredOrCoolingDownLocal(providerId, lower)
      );
    });

    if (candidates.length === 0) return null;

    if (analysisMode === 'fast') {
      const fastPick = candidates.find((m) => {
        const l = m.id.toLowerCase();
        return (
          l.includes('flash-lite') ||
          l.includes('flash') ||
          l.includes('haiku') ||
          l.includes('mini') ||
          l.includes('nano')
        );
      });
      if (fastPick) return fastPick.id;
    } else {
      const deepPick = candidates.find((m) => {
        const l = m.id.toLowerCase();
        return (
          l.includes('argon') ||
          l.includes('sonnet') ||
          l.includes('opus') ||
          l.includes('pro') ||
          l.includes('gpt-4o')
        );
      });
      if (deepPick) return deepPick.id;
    }

    if (providerId === 'claude') {
      const sonnet = candidates.find((m) => m.id.toLowerCase().includes('sonnet'));
      if (sonnet) return sonnet.id;
      const haiku = candidates.find((m) => m.id.toLowerCase().includes('haiku'));
      if (haiku) return haiku.id;
      return candidates[0].id;
    }

    const preferred = candidates.find((m) => {
      const l = m.id.toLowerCase();
      return l.includes('gpt-4o') || l.includes('sonnet') || l.includes('flash');
    });
    return preferred?.id ?? candidates[0].id;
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
