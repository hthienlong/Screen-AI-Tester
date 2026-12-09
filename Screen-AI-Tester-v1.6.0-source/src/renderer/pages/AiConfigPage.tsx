import React, { useEffect, useState } from 'react';
import {
  AI_PROVIDER_META,
  DEFAULT_CUSTOM_BASE_URL,
  QUESTION_TYPE_LABELS,
  getDefaultModelsForProvider,
} from '../../shared/constants/defaults';
import type {
  AiAnalysisMode,
  AiConfigStatus,
  AiProviderId,
  AiRequestSnapshot,
  AiSettings,
  FetchModelsResult,
  QuotaSnapshot,
  TestConnectionResult,
} from '../../shared/types/ai';
import { QuotaTrackerCard } from '../components/QuotaTrackerCard';

interface AiConfigPageProps {
  configStatus: AiConfigStatus | null;
  requestSnapshot: AiRequestSnapshot | null;
  quotaSnapshot: QuotaSnapshot | null;
  testingConnection: boolean;
  loadingModels: boolean;
  lastTestResult: TestConnectionResult | null;
  hasLastCapture: boolean;
  onSaveApiKey: (apiKey: string) => Promise<{ ok: boolean; error?: string }>;
  onDeleteApiKey: () => Promise<unknown>;
  onUpdateSettings: (patch: Partial<AiSettings>) => Promise<unknown>;
  onTestConnection: (override?: {
    apiKey?: string;
    model?: string;
    strictModel?: boolean;
  }) => Promise<TestConnectionResult>;
  onFetchModels: (apiKeyOverride?: string) => Promise<FetchModelsResult>;
  onAnalyzeLastCapture: (analysisMode?: AiAnalysisMode) => Promise<unknown>;
  onCancelRequest: () => Promise<unknown>;
  onRetryRequest: () => Promise<unknown>;
  onUpdateQuotaModel: (
    modelId: string,
    patch: { usedToday?: number; dailyLimit?: number; clearLock?: boolean }
  ) => Promise<QuotaSnapshot>;
  onResetAllQuota: () => Promise<QuotaSnapshot>;
}

const STATE_LABELS: Record<AiRequestSnapshot['state'], { text: string; dot: string }> = {
  idle: { text: 'Sẵn sàng', dot: 'success' },
  capturing: { text: 'Đang chụp màn hình...', dot: 'warning' },
  processing: { text: 'Đang phân tích AI...', dot: 'warning' },
  success: { text: 'Hoàn tất', dot: 'success' },
  error: { text: 'Lỗi', dot: 'danger' },
  cancelled: { text: 'Đã huỷ', dot: 'warning' },
};

export const AiConfigPage: React.FC<AiConfigPageProps> = ({
  configStatus,
  requestSnapshot,
  quotaSnapshot,
  testingConnection,
  loadingModels,
  lastTestResult,
  hasLastCapture,
  onSaveApiKey,
  onDeleteApiKey,
  onUpdateSettings,
  onTestConnection,
  onFetchModels,
  onAnalyzeLastCapture,
  onCancelRequest,
  onRetryRequest,
  onUpdateQuotaModel,
  onResetAllQuota,
}) => {
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [baseUrlInput, setBaseUrlInput] = useState('');
  const [customFastInput, setCustomFastInput] = useState('');
  const [useCustomFast, setUseCustomFast] = useState(false);
  const [customDeepInput, setCustomDeepInput] = useState('');
  const [useCustomDeep, setUseCustomDeep] = useState(false);
  const [modelMessage, setModelMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [keyMessage, setKeyMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [savingKey, setSavingKey] = useState(false);

  const syncedProvider: AiProviderId =
    configStatus?.settings.provider === 'claude'
      ? 'claude'
      : configStatus?.settings.provider === 'custom'
      ? 'custom'
      : 'gemini';

  const activeFastModel =
    configStatus?.settings.fastModel?.trim() ||
    configStatus?.settings.providerModeModels?.[syncedProvider]?.fast?.trim() ||
    AI_PROVIDER_META[syncedProvider].defaultFastModel;

  const activeDeepModel =
    configStatus?.settings.deepModel?.trim() ||
    configStatus?.settings.providerModeModels?.[syncedProvider]?.deep?.trim() ||
    AI_PROVIDER_META[syncedProvider].defaultDeepModel;

  useEffect(() => {
    if (!configStatus) return;
    if (syncedProvider === 'custom') {
      setBaseUrlInput(configStatus.settings.customBaseUrl ?? DEFAULT_CUSTOM_BASE_URL);
    } else if (syncedProvider === 'claude') {
      setBaseUrlInput(configStatus.settings.claudeBaseUrl ?? '');
    } else {
      setBaseUrlInput('');
    }
  }, [
    configStatus?.settings.provider,
    configStatus?.settings.customBaseUrl,
    configStatus?.settings.claudeBaseUrl,
    syncedProvider,
  ]);

  useEffect(() => {
    if (!configStatus) return;
    const list =
      configStatus.availableModels && configStatus.availableModels.length > 0
        ? configStatus.availableModels
        : getDefaultModelsForProvider(syncedProvider);
    const fastInList = list.some((m) => m.id === activeFastModel);
    const deepInList = list.some((m) => m.id === activeDeepModel);
    setCustomFastInput(activeFastModel);
    setCustomDeepInput(activeDeepModel);
    setUseCustomFast(!fastInList);
    setUseCustomDeep(!deepInList);
  }, [syncedProvider, activeFastModel, activeDeepModel, configStatus?.availableModels]);

  if (!configStatus) {
    return (
      <div className="page-container">
        <div className="card">
          <h2 className="card-title">Đang tải cấu hình Gemini AI...</h2>
        </div>
      </div>
    );
  }

  const activeProvider: AiProviderId = syncedProvider;
  const providerMeta = AI_PROVIDER_META[activeProvider];

  const handleSaveBaseUrl = async (overrideUrl?: string) => {
    const nextUrl = (overrideUrl ?? baseUrlInput).trim();
    if (activeProvider === 'custom') {
      const normalized = nextUrl || DEFAULT_CUSTOM_BASE_URL;
      setBaseUrlInput(normalized);
      await onUpdateSettings({ customBaseUrl: normalized });
      setKeyMessage({ kind: 'ok', text: `Đã lưu Base URL: ${normalized}` });
    } else if (activeProvider === 'claude') {
      setBaseUrlInput(nextUrl);
      await onUpdateSettings({ claudeBaseUrl: nextUrl });
      setKeyMessage({
        kind: 'ok',
        text: nextUrl
          ? `Đã lưu Claude Proxy Base URL: ${nextUrl}`
          : 'Đã đặt lại về máy chủ Anthropic chính chủ (https://api.anthropic.com/v1).',
      });
    }
  };

  const handlePasteBaseUrl = async () => {
    const clip = (await window.electronAPI?.readClipboardText())?.trim() ?? '';
    if (!clip) return;
    setBaseUrlInput(clip);
    await handleSaveBaseUrl(clip);
  };

  const modelList =
    configStatus.availableModels && configStatus.availableModels.length > 0
      ? configStatus.availableModels
      : getDefaultModelsForProvider(activeProvider);
  const isFastKnown = modelList.some((m) => m.id === activeFastModel);
  const isDeepKnown = modelList.some((m) => m.id === activeDeepModel);
  const fastSelectValue = useCustomFast || !isFastKnown ? '__custom__' : activeFastModel;
  const deepSelectValue = useCustomDeep || !isDeepKnown ? '__custom__' : activeDeepModel;

  const handleSelectProvider = async (nextProvider: AiProviderId) => {
    if (nextProvider === activeProvider) return;
    setApiKeyInput('');
    setKeyMessage(null);
    setModelMessage(null);
    await onUpdateSettings({ provider: nextProvider });
  };

  const ensureBaseUrlPersisted = async () => {
    const nextUrl = baseUrlInput.trim();
    if (activeProvider === 'custom') {
      const normalized = nextUrl || DEFAULT_CUSTOM_BASE_URL;
      if (normalized !== (configStatus.settings.customBaseUrl ?? DEFAULT_CUSTOM_BASE_URL)) {
        setBaseUrlInput(normalized);
        await onUpdateSettings({ customBaseUrl: normalized });
      }
    } else if (activeProvider === 'claude') {
      if (nextUrl !== (configStatus.settings.claudeBaseUrl ?? '')) {
        await onUpdateSettings({ claudeBaseUrl: nextUrl });
      }
    }
  };

  const handleFetchModels = async () => {
    setKeyMessage(null);
    await ensureBaseUrlPersisted();
    const res = await onFetchModels(apiKeyInput.trim() || undefined);
    if (res.ok) {
      setKeyMessage({
        kind: 'ok',
        text: `Đã tải ${res.models.length} mô hình khả dụng từ ${providerMeta.name}${
          res.recommendedModel ? ` (Đề xuất: ${res.recommendedModel})` : ''
        }.`,
      });
    } else {
      setKeyMessage({
        kind: 'error',
        text: res.error ?? `Không thể tải danh sách mô hình từ ${providerMeta.name}.`,
      });
    }
  };

  const handlePasteApiKey = async () => {
    setKeyMessage(null);
    const clip = (await window.electronAPI?.readClipboardText())?.trim() ?? '';
    if (!clip) {
      setKeyMessage({
        kind: 'error',
        text: 'Bộ nhớ tạm (Clipboard) hiện đang trống. Hãy sao chép API Key trước rồi bấm Dán.',
      });
      return;
    }
    setApiKeyInput(clip);
  };

  const handleSaveKey = async (e: React.FormEvent) => {
    e.preventDefault();
    setKeyMessage(null);
    const trimmed = apiKeyInput.trim();
    if (!trimmed) {
      setKeyMessage({
        kind: 'error',
        text: `Vui lòng dán ${providerMeta.shortName} API Key trước khi lưu.`,
      });
      return;
    }

    setSavingKey(true);
    try {
      await ensureBaseUrlPersisted();
      const res = await onSaveApiKey(trimmed);
      if (res.ok) {
        setApiKeyInput('');
        const fetched = await onFetchModels(trimmed);
        setKeyMessage({
          kind: 'ok',
          text: fetched.ok
            ? `Đã lưu API Key bằng Windows DPAPI và tải ${fetched.models.length} mô hình khả dụng.`
            : 'Đã mã hoá và lưu API Key an toàn bằng Windows DPAPI.',
        });
      } else {
        setKeyMessage({ kind: 'error', text: res.error ?? 'Không thể lưu API Key.' });
      }
    } finally {
      setSavingKey(false);
    }
  };

  const handleDeleteKey = async () => {
    setKeyMessage(null);
    await onDeleteApiKey();
    setKeyMessage({ kind: 'ok', text: `Đã xoá ${providerMeta.shortName} API Key khỏi máy.` });
  };

  const saveModeModel = async (mode: AiAnalysisMode, rawModelId: string) => {
    const trimmed = rawModelId.trim();
    if (!trimmed) {
      setModelMessage({ kind: 'error', text: 'Vui lòng nhập mã mô hình hợp lệ trước khi áp dụng.' });
      return '';
    }
    const modeLabel = mode === 'fast' ? 'Chế độ Nhanh' : 'Chế độ Sâu';
    const patch: Partial<AiSettings> =
      mode === 'fast' ? { fastModel: trimmed } : { deepModel: trimmed };
    await onUpdateSettings(patch);
    const inList = modelList.some((m) => m.id === trimmed);
    if (mode === 'fast') {
      setCustomFastInput(trimmed);
      setUseCustomFast(!inList);
    } else {
      setCustomDeepInput(trimmed);
      setUseCustomDeep(!inList);
    }
    setModelMessage({
      kind: 'ok',
      text: `Đã lưu mô hình ${modeLabel}: ${trimmed}`,
    });
    return trimmed;
  };

  const handleModeDropdown = async (mode: AiAnalysisMode, val: string) => {
    setModelMessage(null);
    if (val === '__custom__') {
      if (mode === 'fast') {
        setUseCustomFast(true);
        setCustomFastInput(activeFastModel);
      } else {
        setUseCustomDeep(true);
        setCustomDeepInput(activeDeepModel);
      }
      return;
    }
    await saveModeModel(mode, val);
  };

  const resolvePendingModel = async (mode: AiAnalysisMode): Promise<string> => {
    const isCustom = mode === 'fast' ? useCustomFast || !isFastKnown : useCustomDeep || !isDeepKnown;
    const pendingInput = mode === 'fast' ? customFastInput.trim() : customDeepInput.trim();
    const saved = mode === 'fast' ? activeFastModel : activeDeepModel;
    if (isCustom && pendingInput && pendingInput !== saved) {
      await onUpdateSettings(mode === 'fast' ? { fastModel: pendingInput } : { deepModel: pendingInput });
      return pendingInput;
    }
    return saved;
  };

  const handleTest = async () => {
    await ensureBaseUrlPersisted();
    const fastToTest = await resolvePendingModel('fast');
    await resolvePendingModel('deep');
    await onTestConnection({
      apiKey: apiKeyInput.trim() || undefined,
      model: fastToTest,
      strictModel: configStatus.settings.autoModelFallback === false,
    });
  };

  const handleTestModeModel = async (mode: AiAnalysisMode) => {
    setModelMessage(null);
    await ensureBaseUrlPersisted();
    const targetModel = await resolvePendingModel(mode);
    await onTestConnection({
      apiKey: apiKeyInput.trim() || undefined,
      model: targetModel,
      strictModel: true,
    });
  };

  const connBadge =
    configStatus.connectionStatus === 'connected'
      ? { label: 'Sẵn sàng / Đã kết nối', dot: 'success' }
      : configStatus.connectionStatus === 'error'
      ? { label: 'Lỗi kết nối', dot: 'danger' }
      : { label: 'Chưa cấu hình API Key', dot: 'warning' };

  const reqState = requestSnapshot?.state ?? 'idle';
  const reqBusy = reqState === 'capturing' || reqState === 'processing';
  const stateMeta = STATE_LABELS[reqState];

  return (
    <div className="page-container">
      <header className="page-header">
        <div>
          <h1 className="page-title">Cấu hình AI (Gemini · Claude · API Proxy)</h1>
          <p className="page-description">
            Chọn nhà cung cấp AI chính chủ hoặc nhập Base URL + Key từ trang bán API trung gian, mã
            hoá an toàn bằng Windows DPAPI.
          </p>
        </div>
        <span className="badge">
          <span className={`status-dot ${connBadge.dot}`} aria-hidden="true" />
          {connBadge.label}
        </span>
      </header>

      {/* AI Provider Selector */}
      <section className="card">
        <div className="card-title-row">
          <h2 className="card-title">Nhà cung cấp AI đang sử dụng</h2>
          <span className="stat-subtext">
            Lưu độc lập cả 3 API Key và chuyển đổi qua lại bất cứ lúc nào.
          </span>
        </div>
        <div className="provider-grid" role="radiogroup" aria-label="Chọn nhà cung cấp AI">
          {(['gemini', 'claude', 'custom'] as AiProviderId[]).map((pid) => {
            const meta = AI_PROVIDER_META[pid];
            const isSelected = activeProvider === pid;
            const hasSavedKey = configStatus.providerKeyStatus?.[pid]?.hasApiKey ?? false;
            return (
              <button
                key={pid}
                type="button"
                role="radio"
                aria-checked={isSelected}
                className={`mode-card${isSelected ? ' active' : ''}`}
                onClick={() => void handleSelectProvider(pid)}
              >
                <div className="mode-card-header">
                  <strong>{meta.name}</strong>
                  <span className={`badge${hasSavedKey ? ' accent' : ''}`}>
                    {hasSavedKey ? 'Đã lưu Key' : 'Chưa có Key'}
                  </span>
                </div>
                <p className="stat-subtext">
                  {pid === 'gemini'
                    ? 'Google AI Studio (Gemini Flash / Pro — có gói miễn phí).'
                    : pid === 'claude'
                    ? 'Anthropic Console (sk-ant-...) hoặc Proxy chuẩn Anthropic.'
                    : 'Trang bán API trung gian (sk-...), OpenAI, OpenRouter, DeepSeek.'}
                </p>
              </button>
            );
          })}
        </div>
      </section>

      {keyMessage && (
        <div
          className={`alert-banner ${keyMessage.kind === 'error' ? 'alert-error' : 'alert-ok'}`}
          role="status"
        >
          <span>{keyMessage.text}</span>
          <button type="button" className="btn-link" onClick={() => setKeyMessage(null)}>
            Đóng
          </button>
        </div>
      )}

      {configStatus.lastConnectionError && !lastTestResult && (
        <div className="alert-banner alert-error" role="alert">
          <span>{configStatus.lastConnectionError}</span>
        </div>
      )}

      {/* API Key Security Card */}
      <section className="card">
        <div className="card-title-row">
          <div>
            <h2 className="card-title">{providerMeta.name} API Key cá nhân</h2>
            <p className="page-description">
              Mỗi người dùng sử dụng API Key cá nhân lấy từ{' '}
              <strong>{providerMeta.consoleName}</strong>.
            </p>
          </div>
          <span className="badge accent">
            {configStatus.encryptionAvailable ? 'Mã hoá Windows DPAPI' : 'Không hỗ trợ DPAPI'}
          </span>
        </div>

        {configStatus.hasApiKey && (
          <div className="binding-row">
            <div>
              <div className="binding-action">
                API Key {providerMeta.shortName} hiện đang được lưu an toàn
              </div>
              <div className="stat-subtext">
                Khóa hiển thị dạng ẩn: <code>{configStatus.maskedApiKey}</code> (chỉ giải mã trong
                Main Process)
              </div>
            </div>
            <button type="button" className="btn btn-sm" onClick={() => void handleDeleteKey()}>
              Xoá API Key
            </button>
          </div>
        )}

        {(activeProvider === 'custom' || activeProvider === 'claude') && (
          <div className="field-group">
            <span className="field-label">
              {activeProvider === 'custom'
                ? 'Địa chỉ máy chủ API (Base URL — lấy từ trang bán API)'
                : 'Base URL Proxy chuẩn Anthropic (Tuỳ chọn — bỏ trống nếu dùng Anthropic chính chủ)'}
            </span>
            <div className="key-form-row">
              <input
                type="url"
                className="text-input"
                placeholder={
                  activeProvider === 'custom'
                    ? 'Ví dụ: https://api.ten-web.com/v1 hoặc https://api.openai.com/v1'
                    : 'Bỏ trống = https://api.anthropic.com/v1 (hoặc dán URL proxy Claude)'
                }
                value={baseUrlInput}
                onChange={(e) => setBaseUrlInput(e.target.value)}
                spellCheck={false}
              />
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => void handlePasteBaseUrl()}
              >
                Dán URL
              </button>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => void handleSaveBaseUrl()}
              >
                Lưu Base URL
              </button>
            </div>
            {activeProvider === 'custom' && (
              <div className="btn-group">
                <span className="stat-subtext">Điền nhanh:</span>
                <button
                  type="button"
                  className="btn-inline"
                  onClick={() => void handleSaveBaseUrl('https://api.openai.com/v1')}
                >
                  OpenAI
                </button>
                <button
                  type="button"
                  className="btn-inline"
                  onClick={() => void handleSaveBaseUrl('https://openrouter.ai/api/v1')}
                >
                  OpenRouter
                </button>
                <button
                  type="button"
                  className="btn-inline"
                  onClick={() => void handleSaveBaseUrl('https://api.deepseek.com/v1')}
                >
                  DeepSeek
                </button>
              </div>
            )}
          </div>
        )}

        <form onSubmit={(e) => void handleSaveKey(e)} className="key-form-row">
          <input
            type="password"
            className="text-input"
            placeholder={
              configStatus.hasApiKey
                ? `Nhập API Key ${providerMeta.shortName} mới để thay đổi (${providerMeta.keyPlaceholder})`
                : `Dán ${providerMeta.shortName} API Key của bạn vào đây (${providerMeta.keyPlaceholder})`
            }
            value={apiKeyInput}
            onChange={(e) => setApiKeyInput(e.target.value)}
            autoComplete="off"
            spellCheck={false}
          />
          <button
            type="button"
            className="btn"
            onClick={() => void handlePasteApiKey()}
            title="Dán nhanh API Key từ Clipboard (hoặc chuột phải vào ô nhập → Dán)"
          >
            Dán nhanh
          </button>
          <button
            type="submit"
            className="btn btn-primary"
            style={{ minWidth: 118 }}
            disabled={savingKey}
          >
            {savingKey ? 'Đang lưu...' : configStatus.hasApiKey ? 'Cập nhật Key' : 'Lưu API Key'}
          </button>
          <button
            type="button"
            className="btn"
            style={{ minWidth: 138 }}
            disabled={testingConnection}
            onClick={() => void handleTest()}
          >
            {testingConnection ? 'Đang kiểm tra...' : 'Kiểm tra kết nối'}
          </button>
        </form>

        {lastTestResult && (
          <div
            className={`test-result${lastTestResult.ok ? ' ok' : ''}`}
            role="status"
          >
            <strong>{lastTestResult.ok ? 'Kết nối thành công:' : 'Kiểm tra thất bại:'}</strong>{' '}
            {lastTestResult.message}
          </div>
        )}

        <p className="stat-subtext">
          <strong>Minh bạch quyền riêng tư:</strong> Ảnh chụp màn hình chỉ được gửi trực tiếp từ
          máy bạn tới {providerMeta.name} API để phân tích câu hỏi. Ứng dụng không gửi dữ liệu cho
          bên thứ ba nào khác và không ghi API Key ra log.
        </p>
      </section>

      {/* Model & Timeout Settings */}
      <section className="card">
        <div className="card-title-row">
          <div>
            <h2 className="card-title">Mô hình AI theo 2 chế độ (Nhanh &amp; Sâu)</h2>
            <p className="page-description">
              Chọn riêng model cho từng chế độ. Dùng <strong>Proxy chuẩn Anthropic</strong> như{' '}
              <code>1gw.gwai.cloud</code> có thể chọn nhanh <code>gemini-3.8-flash</code> /{' '}
              <code>gemini-4-argon</code> hoặc nhập bất kỳ mã model nào.
            </p>
          </div>
          <button
            type="button"
            className="btn btn-sm"
            disabled={loadingModels || (!configStatus.hasApiKey && !apiKeyInput.trim())}
            onClick={() => void handleFetchModels()}
          >
            {loadingModels
              ? 'Đang tải...'
              : activeProvider === 'claude'
              ? 'Tải danh sách mô hình từ Anthropic'
              : activeProvider === 'custom'
              ? 'Tải danh sách mô hình từ API Proxy'
              : 'Tải danh sách mô hình từ Google'}
          </button>
        </div>

        {modelMessage && (
          <div
            className={`alert-banner ${modelMessage.kind === 'error' ? 'alert-error' : 'alert-ok'}`}
            role="status"
          >
            <span>{modelMessage.text}</span>
            <button type="button" className="btn-link" onClick={() => setModelMessage(null)}>
              Đóng
            </button>
          </div>
        )}

        <div className="mode-model-grid">
          {(
            [
              {
                mode: 'fast' as AiAnalysisMode,
                title: 'Chế độ Nhanh',
                hotkey: 'F8 / M4',
                badgeText: 'Tốc độ cao',
                hint: 'Dành cho trắc nghiệm thông thường, câu ngắn — ưu tiên phản hồi nhanh và tiết kiệm lượt/credit.',
                savedModel: activeFastModel,
                selectVal: fastSelectValue,
                showCustomInput: useCustomFast || !isFastKnown,
                customVal: customFastInput,
                presets:
                  activeProvider === 'claude' && baseUrlInput.trim()
                    ? ['gemini-3.8-flash', 'gemini-4-argon']
                    : [],
                testLabel: 'Test Nhanh',
              },
              {
                mode: 'deep' as AiAnalysisMode,
                title: 'Chế độ Sâu',
                hotkey: 'Alt + F8',
                badgeText: 'Chính xác tối đa',
                hint: 'Dành cho câu khó, toán, code, bẫy nhiều lựa chọn — suy luận kỹ từng bước trước khi chốt đáp án.',
                savedModel: activeDeepModel,
                selectVal: deepSelectValue,
                showCustomInput: useCustomDeep || !isDeepKnown,
                customVal: customDeepInput,
                presets:
                  activeProvider === 'claude' && baseUrlInput.trim()
                    ? ['gemini-4-argon', 'gemini-3.8-flash']
                    : [],
                testLabel: 'Test Sâu',
              },
            ] as const
          ).map((cfg) => (
            <div key={cfg.mode} className="mode-model-box">
              <div className="mode-card-header">
                <div>
                  <strong>{cfg.title}</strong>{' '}
                  <kbd className="kbd-badge">{cfg.hotkey}</kbd>
                </div>
                <span className="badge accent">{cfg.badgeText}</span>
              </div>
              <p className="stat-subtext">{cfg.hint}</p>

              <label className="field-group">
                <span className="field-label">
                  Mô hình {providerMeta.shortName} ({cfg.title})
                </span>
                <select
                  className="select-input"
                  value={cfg.selectVal}
                  onChange={(e) => void handleModeDropdown(cfg.mode, e.target.value)}
                >
                  {modelList.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                  <option value="__custom__">
                    {!modelList.some((m) => m.id === cfg.savedModel)
                      ? `Tuỳ chỉnh: ${cfg.savedModel}`
                      : 'Nhập mã mô hình tuỳ chỉnh...'}
                  </option>
                </select>
              </label>

              {cfg.showCustomInput && (
                <div className="key-form-row">
                  <input
                    type="text"
                    className="text-input"
                    placeholder={
                      activeProvider === 'claude'
                        ? 'Ví dụ: gemini-3.8-flash, gemini-4-argon, claude-sonnet-4-6'
                        : activeProvider === 'custom'
                        ? 'Ví dụ: gpt-4o-mini hoặc tên model từ trang bán API'
                        : 'Ví dụ: gemini-3.5-flash-lite hoặc gemini-3.8-flash'
                    }
                    value={cfg.customVal}
                    onChange={(e) =>
                      cfg.mode === 'fast'
                        ? setCustomFastInput(e.target.value)
                        : setCustomDeepInput(e.target.value)
                    }
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void saveModeModel(cfg.mode, cfg.customVal);
                      }
                    }}
                    spellCheck={false}
                  />
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    onClick={() => void saveModeModel(cfg.mode, cfg.customVal)}
                  >
                    Áp dụng
                  </button>
                </div>
              )}

              {cfg.presets.length > 0 && (
                <div className="btn-group">
                  <span className="stat-subtext">Chọn nhanh Proxy:</span>
                  {cfg.presets.map((presetId) => (
                    <button
                      key={presetId}
                      type="button"
                      className={`btn-inline${cfg.savedModel === presetId ? ' active' : ''}`}
                      onClick={() => void saveModeModel(cfg.mode, presetId)}
                    >
                      {presetId}
                    </button>
                  ))}
                </div>
              )}

              <div className="mode-model-footer">
                <span className="stat-subtext">
                  Đang dùng: <code>{cfg.savedModel}</code>
                </span>
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={testingConnection}
                  onClick={() => void handleTestModeModel(cfg.mode)}
                  title="Kiểm tra đúng model này (không tự nhảy sang model khác)"
                >
                  {testingConnection ? 'Đang test...' : cfg.testLabel}
                </button>
              </div>
            </div>
          ))}
        </div>

        <label className="field-group">
          <span className="field-label">Giới hạn thời gian chờ mỗi lượt (Timeout chống treo)</span>
          <select
            className="select-input"
            value={String(configStatus.settings.timeoutMs)}
            onChange={(e) =>
              void onUpdateSettings({ timeoutMs: Number.parseInt(e.target.value, 10) })
            }
          >
            <option value="0">Tự động tối ưu chống treo (Nhanh: 18s · Sâu: 40s — Khuyên dùng)</option>
            <option value="15000">15 giây</option>
            <option value="30000">30 giây</option>
            <option value="45000">45 giây</option>
            <option value="60000">60 giây (1 phút)</option>
            <option value="90000">90 giây</option>
            {![0, 15000, 30000, 45000, 60000, 90000].includes(
              configStatus.settings.timeoutMs
            ) && (
              <option value={String(configStatus.settings.timeoutMs)}>
                {Math.round(configStatus.settings.timeoutMs / 1000)} giây (Đã lưu trước đó)
              </option>
            )}
          </select>
          <span className="stat-subtext">
            Nếu 1 model bị treo quá thời gian này, app sẽ ngắt socket thật sự và tự nhảy sang
            model kế tiếp (vẫn bấm <code>F9</code> / <code>M3</code> để huỷ ngay lập tức).
          </span>
        </label>

        <div className="binding-row">
          <div>
            <div className="binding-action">Chế độ phân tích cho Chụp vùng chọn (Shift+F8 / M5)</div>
            <div className="stat-subtext">
              Chọn <strong>Chế độ Sâu</strong> nếu bạn hay khoanh vùng bài khó / tính toán, hoặc{' '}
              <strong>Chế độ Nhanh</strong> để dùng model Nhanh tiết kiệm lượt/credit.
            </div>
          </div>
          <div className="segmented-control" role="radiogroup" aria-label="Chế độ chụp vùng chọn">
            <button
              type="button"
              role="radio"
              aria-checked={configStatus.settings.regionAnalysisMode === 'fast'}
              className={`segmented-btn${
                configStatus.settings.regionAnalysisMode === 'fast' ? ' active' : ''
              }`}
              onClick={() => void onUpdateSettings({ regionAnalysisMode: 'fast' })}
            >
              Nhanh ({activeFastModel})
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={(configStatus.settings.regionAnalysisMode ?? 'deep') === 'deep'}
              className={`segmented-btn${
                (configStatus.settings.regionAnalysisMode ?? 'deep') === 'deep' ? ' active' : ''
              }`}
              onClick={() => void onUpdateSettings({ regionAnalysisMode: 'deep' })}
            >
              Sâu ({activeDeepModel})
            </button>
          </div>
        </div>

        <div className="binding-row">
          <div>
            <div className="binding-action">
              Tự động định tuyến &amp; chuyển model dự phòng (429 / 5xx / Timeout)
            </div>
            <div className="stat-subtext">
              Tắt tuỳ chọn này nếu bạn muốn app chạy <strong>chính xác 100%</strong> model bạn đã
              nhập (không tự nhảy sang model dự phòng khi gặp lỗi).
            </div>
          </div>
          <label className="switch-label">
            <input
              type="checkbox"
              checked={configStatus.settings.autoModelFallback !== false}
              onChange={(e) => void onUpdateSettings({ autoModelFallback: e.target.checked })}
            />
            <span>{configStatus.settings.autoModelFallback !== false ? 'Đang bật' : 'Đã tắt'}</span>
          </label>
        </div>
      </section>

      {/* Local Quota Tracker (Gemini RPD / RPM + America/Los_Angeles reset countdown) */}
      {activeProvider === 'gemini' && (
        <QuotaTrackerCard
          quota={quotaSnapshot}
          onUpdateModel={onUpdateQuotaModel}
          onResetAll={onResetAllQuota}
        />
      )}

      {/* Live AI Processing & Structured Output Viewer */}
      <section className="card">
        <div className="card-title-row">
          <div>
            <h2 className="card-title">Kết quả phân tích AI gần nhất</h2>
            <p className="page-description">
              Bấm phím <strong>Chế độ Nhanh</strong> (<code>F8</code> / <code>M4</code>),{' '}
              <strong>Chế độ Sâu</strong> (<code>Alt+F8</code>) hoặc <strong>Chụp vùng chọn</strong>{' '}
              (<code>Shift+F8</code> / <code>M5</code>) — kết quả sẽ hiện trên Lớp phủ nổi và đồng bộ
              tại đây.
            </p>
          </div>
          <span className="badge">
            <span className={`status-dot ${stateMeta.dot}`} aria-hidden="true" />
            {stateMeta.text}
          </span>
        </div>

        <div className="btn-group">
          <button
            type="button"
            className="btn btn-primary"
            disabled={reqBusy || !hasLastCapture}
            onClick={() => void onAnalyzeLastCapture('fast')}
          >
            Phân tích lại (Nhanh)
          </button>
          <button
            type="button"
            className="btn"
            disabled={reqBusy || !hasLastCapture}
            onClick={() => void onAnalyzeLastCapture('deep')}
          >
            Phân tích lại (Sâu)
          </button>
          {reqBusy && (
            <button type="button" className="btn" onClick={() => void onCancelRequest()}>
              Huỷ yêu cầu (F9 / M3)
            </button>
          )}
          {!reqBusy && requestSnapshot?.canRetry && (
            <button type="button" className="btn" onClick={() => void onRetryRequest()}>
              Thử lại (Retry)
            </button>
          )}
        </div>

        {requestSnapshot && reqBusy && (
          <div className="ai-loading-box" role="status">
            <span className="spinner" aria-hidden="true" />
            <div>
              <strong>{requestSnapshot.stageText}</strong>
              <div className="stat-subtext">
                Chế độ: <strong>{requestSnapshot.analysisMode === 'deep' ? 'Sâu' : 'Nhanh'}</strong>{' '}
                · Mô hình: <code>{requestSnapshot.model}</code>
                {requestSnapshot.quotaSummary
                  ? ` (${requestSnapshot.quotaSummary.used}/${requestSnapshot.quotaSummary.limit})`
                  : ''}{' '}
                · Bấm F9 / M3 để huỷ ngay.
              </div>
              {requestSnapshot.fallbackNotice && (
                <div className="stat-subtext" style={{ color: 'var(--accent)', marginTop: 2 }}>
                  ↪ {requestSnapshot.fallbackNotice}
                </div>
              )}
            </div>
          </div>
        )}

        {requestSnapshot?.state === 'error' && requestSnapshot.error && (
          <div className="alert-banner alert-error" role="alert">
            <div>
              <strong>Lỗi ({requestSnapshot.error.code}):</strong> {requestSnapshot.error.message}
            </div>
          </div>
        )}

        {requestSnapshot?.state === 'cancelled' && (
          <div className="alert-banner alert-neutral" role="status">
            <span>{requestSnapshot.stageText}</span>
          </div>
        )}

        {requestSnapshot?.state === 'success' && requestSnapshot.result && (
          <div className="ai-result-card">
            <div className="ai-result-header">
              <div className="btn-group">
                {requestSnapshot.analysisMode && (
                  <span className="badge accent">
                    {requestSnapshot.analysisMode === 'deep' ? 'Chế độ Sâu' : 'Chế độ Nhanh'}
                  </span>
                )}
                {requestSnapshot.model && (
                  <span className="badge">
                    {requestSnapshot.model}
                    {requestSnapshot.quotaSummary
                      ? ` (${requestSnapshot.quotaSummary.used}/${requestSnapshot.quotaSummary.limit})`
                      : ''}
                  </span>
                )}
                <span className={`badge ${requestSnapshot.result.success ? 'accent' : ''}`}>
                  {QUESTION_TYPE_LABELS[requestSnapshot.result.question_type]}
                </span>
                {requestSnapshot.durationMs && (
                  <span className="badge">{(requestSnapshot.durationMs / 1000).toFixed(2)}s</span>
                )}
              </div>
              <span
                className="badge"
                title="Chỉ số ước lượng tự đánh giá của AI, không phải xác suất thống kê tuyệt đối"
              >
                Độ tin cậy: {requestSnapshot.result.confidence.toFixed(2)}
              </span>
            </div>

            {requestSnapshot.fallbackNotice && (
              <div className="alert-banner alert-neutral" style={{ padding: '8px 12px' }}>
                <span>↪ {requestSnapshot.fallbackNotice}</span>
              </div>
            )}

            {requestSnapshot.result.question && (
              <div className="ai-field">
                <span className="card-label">Câu hỏi nhận diện</span>
                <div className="ai-text">{requestSnapshot.result.question}</div>
              </div>
            )}

            {requestSnapshot.result.success ? (
              <div className="ai-answer-box">
                <span className="card-label">Đáp án</span>
                <div className="ai-answer-main">{requestSnapshot.result.answer}</div>
                {requestSnapshot.result.answer_content &&
                  requestSnapshot.result.answer_content !== requestSnapshot.result.answer && (
                    <div className="ai-answer-content">{requestSnapshot.result.answer_content}</div>
                  )}
              </div>
            ) : (
              <div className="alert-banner alert-neutral">
                <span>Không thể xác định đáp án chắc chắn từ ảnh chụp này.</span>
              </div>
            )}

            {requestSnapshot.result.explanation && (
              <div className="ai-field">
                <span className="card-label">Giải thích</span>
                <div className="ai-text">{requestSnapshot.result.explanation}</div>
              </div>
            )}

            <details className="json-details">
              <summary>Xem JSON đã xác thực (Zod Validated)</summary>
              <pre className="json-pre">
                {JSON.stringify(requestSnapshot.result, null, 2)}
              </pre>
            </details>
          </div>
        )}
      </section>
    </div>
  );
};
