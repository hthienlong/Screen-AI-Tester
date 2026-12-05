import React, { useState } from 'react';
import { GEMINI_MODEL_OPTIONS, QUESTION_TYPE_LABELS } from '../../shared/constants/defaults';
import type {
  AiConfigStatus,
  AiRequestSnapshot,
  AiSettings,
  FetchModelsResult,
  TestConnectionResult,
} from '../../shared/types/ai';

interface AiConfigPageProps {
  configStatus: AiConfigStatus | null;
  requestSnapshot: AiRequestSnapshot | null;
  testingConnection: boolean;
  loadingModels: boolean;
  lastTestResult: TestConnectionResult | null;
  hasLastCapture: boolean;
  onSaveApiKey: (apiKey: string) => Promise<{ ok: boolean; error?: string }>;
  onDeleteApiKey: () => Promise<unknown>;
  onUpdateSettings: (patch: Partial<AiSettings>) => Promise<unknown>;
  onTestConnection: (override?: { apiKey?: string; model?: string }) => Promise<TestConnectionResult>;
  onFetchModels: (apiKeyOverride?: string) => Promise<FetchModelsResult>;
  onAnalyzeLastCapture: () => Promise<unknown>;
  onCancelRequest: () => Promise<unknown>;
  onRetryRequest: () => Promise<unknown>;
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
}) => {
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [customModel, setCustomModel] = useState('');
  const [useCustomModel, setUseCustomModel] = useState(false);
  const [keyMessage, setKeyMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [savingKey, setSavingKey] = useState(false);

  if (!configStatus) {
    return (
      <div className="page-container">
        <div className="card">
          <h2 className="card-title">Đang tải cấu hình Gemini AI...</h2>
        </div>
      </div>
    );
  }

  const modelList =
    configStatus.availableModels && configStatus.availableModels.length > 0
      ? configStatus.availableModels
      : GEMINI_MODEL_OPTIONS;
  const isKnownPreset = modelList.some((m) => m.id === configStatus.settings.model);
  const currentSelectValue = useCustomModel || !isKnownPreset ? '__custom__' : configStatus.settings.model;

  const handleFetchModels = async () => {
    setKeyMessage(null);
    const res = await onFetchModels(apiKeyInput.trim() || undefined);
    if (res.ok) {
      setUseCustomModel(false);
      setKeyMessage({
        kind: 'ok',
        text: `Đã tải ${res.models.length} mô hình khả dụng từ Google Gemini${
          res.recommendedModel ? ` (Đề xuất: ${res.recommendedModel})` : ''
        }.`,
      });
    } else {
      setKeyMessage({
        kind: 'error',
        text: res.error ?? 'Không thể tải danh sách mô hình từ Google.',
      });
    }
  };

  const handleSaveKey = async (e: React.FormEvent) => {
    e.preventDefault();
    setKeyMessage(null);
    const trimmed = apiKeyInput.trim();
    if (!trimmed) {
      setKeyMessage({ kind: 'error', text: 'Vui lòng dán Gemini API Key trước khi lưu.' });
      return;
    }

    setSavingKey(true);
    try {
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
    setKeyMessage({ kind: 'ok', text: 'Đã xoá Gemini API Key khỏi máy.' });
  };

  const handleModelDropdown = async (val: string) => {
    if (val === '__custom__') {
      setUseCustomModel(true);
      setCustomModel(configStatus.settings.model);
    } else {
      setUseCustomModel(false);
      await onUpdateSettings({ model: val });
    }
  };

  const handleSaveCustomModel = async () => {
    const trimmed = customModel.trim();
    if (!trimmed) return;
    await onUpdateSettings({ model: trimmed });
  };

  const handleTest = async () => {
    await onTestConnection({
      apiKey: apiKeyInput.trim() || undefined,
      model: useCustomModel && customModel.trim() ? customModel.trim() : configStatus.settings.model,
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
          <h1 className="page-title">Cấu hình AI (Google Gemini)</h1>
          <p className="page-description">
            Thiết lập Gemini API Key cá nhân, chọn mô hình phân tích ảnh và kiểm tra trực tiếp
            luồng trả lời JSON có cấu trúc.
          </p>
        </div>
        <span className="badge">
          <span className={`status-dot ${connBadge.dot}`} aria-hidden="true" />
          {connBadge.label}
        </span>
      </header>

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
            <h2 className="card-title">Gemini API Key cá nhân</h2>
            <p className="page-description">
              Mỗi người dùng sử dụng API Key miễn phí hoặc trả phí từ{' '}
              <strong>Google AI Studio (aistudio.google.com)</strong>.
            </p>
          </div>
          <span className="badge accent">
            {configStatus.encryptionAvailable ? 'Mã hoá Windows DPAPI' : 'Không hỗ trợ DPAPI'}
          </span>
        </div>

        {configStatus.hasApiKey && (
          <div className="binding-row">
            <div>
              <div className="binding-action">API Key hiện đang được lưu an toàn</div>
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

        <form onSubmit={(e) => void handleSaveKey(e)} className="key-form-row">
          <input
            type="password"
            className="text-input"
            placeholder={
              configStatus.hasApiKey
                ? 'Nhập API Key mới để thay đổi (AIza...)'
                : 'Dán Gemini API Key của bạn vào đây (AIza...)'
            }
            value={apiKeyInput}
            onChange={(e) => setApiKeyInput(e.target.value)}
            autoComplete="off"
            spellCheck={false}
          />
          <button type="submit" className="btn btn-primary" disabled={savingKey}>
            {savingKey ? 'Đang lưu...' : configStatus.hasApiKey ? 'Cập nhật Key' : 'Lưu API Key'}
          </button>
          <button
            type="button"
            className="btn"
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
          máy bạn tới Google Gemini API để phân tích câu hỏi. Ứng dụng không gửi dữ liệu cho bên
          thứ ba nào khác và không ghi API Key ra log.
        </p>
      </section>

      {/* Model & Timeout Settings */}
      <section className="card">
        <div className="card-title-row">
          <h2 className="card-title">Mô hình AI &amp; Thời gian chờ</h2>
          <button
            type="button"
            className="btn btn-sm"
            disabled={loadingModels || (!configStatus.hasApiKey && !apiKeyInput.trim())}
            onClick={() => void handleFetchModels()}
          >
            {loadingModels ? 'Đang tải...' : 'Tải danh sách mô hình từ Google'}
          </button>
        </div>
        <div className="settings-grid">
          <label className="field-group">
            <span className="field-label">Chọn mô hình Gemini</span>
            <select
              className="select-input"
              value={currentSelectValue}
              onChange={(e) => void handleModelDropdown(e.target.value)}
            >
              {modelList.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
              <option value="__custom__">Nhập mã mô hình tuỳ chỉnh...</option>
            </select>
            <span className="stat-subtext">
              {modelList.find((m) => m.id === configStatus.settings.model)?.description ??
                `Đang dùng mô hình tuỳ chỉnh: ${configStatus.settings.model}`}
            </span>
          </label>

          <label className="field-group">
            <span className="field-label">Giới hạn thời gian chờ (Timeout)</span>
            <select
              className="select-input"
              value={String(configStatus.settings.timeoutMs)}
              onChange={(e) =>
                void onUpdateSettings({ timeoutMs: Number.parseInt(e.target.value, 10) })
              }
            >
              <option value="15000">15 giây (Nhanh)</option>
              <option value="30000">30 giây (Mặc định — Khuyên dùng)</option>
              <option value="45000">45 giây (Cho câu hỏi toán/code dài)</option>
              <option value="60000">60 giây (Mạng chậm / Gemini Pro)</option>
            </select>
            <span className="stat-subtext">
              Hệ thống chỉ xử lý 1 yêu cầu tại một thời điểm để tránh trùng lặp và chạm Rate Limit.
            </span>
          </label>
        </div>

        {(useCustomModel || !isKnownPreset) && (
          <div className="key-form-row">
            <input
              type="text"
              className="text-input"
              placeholder="Ví dụ: gemini-2.5-flash-lite"
              value={customModel}
              onChange={(e) => setCustomModel(e.target.value)}
            />
            <button
              type="button"
              className="btn"
              onClick={() => void handleSaveCustomModel()}
            >
              Áp dụng mã mô hình
            </button>
          </div>
        )}
      </section>

      {/* Live AI Processing & Structured Output Viewer */}
      <section className="card">
        <div className="card-title-row">
          <div>
            <h2 className="card-title">Kết quả phân tích AI gần nhất</h2>
            <p className="page-description">
              Bấm <code>F8</code> / <code>M4</code> hoặc <code>Shift+F8</code> / <code>M5</code> từ
              bất kỳ cửa sổ nào — kết quả sẽ hiện trên Lớp phủ nổi và đồng bộ tại đây để xem chi
              tiết.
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
            onClick={() => void onAnalyzeLastCapture()}
          >
            Phân tích lại ảnh vừa chụp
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
                Yêu cầu #{requestSnapshot.requestId} · Mô hình: {requestSnapshot.model} · Bấm F9 /
                M3 để huỷ bất cứ lúc nào.
              </div>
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
                Độ tin cậy ước lượng: {requestSnapshot.result.confidence.toFixed(2)}
              </span>
            </div>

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
