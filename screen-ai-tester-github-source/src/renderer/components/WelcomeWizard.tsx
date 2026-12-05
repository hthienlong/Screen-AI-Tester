import React, { useState } from 'react';
import { GEMINI_MODEL_OPTIONS } from '../../shared/constants/defaults';
import type {
  AiConfigStatus,
  AiSettings,
  FetchModelsResult,
  TestConnectionResult,
} from '../../shared/types/ai';

interface WelcomeWizardProps {
  aiConfig: AiConfigStatus;
  testingConnection: boolean;
  loadingModels: boolean;
  onSaveApiKey: (apiKey: string) => Promise<{ ok: boolean; error?: string }>;
  onUpdateAiSettings: (patch: Partial<AiSettings>) => Promise<unknown>;
  onTestConnection: (override?: {
    apiKey?: string;
    model?: string;
  }) => Promise<TestConnectionResult>;
  onFetchModels: (apiKeyOverride?: string) => Promise<FetchModelsResult>;
  onComplete: () => Promise<void>;
}

export const WelcomeWizard: React.FC<WelcomeWizardProps> = ({
  aiConfig,
  testingConnection,
  loadingModels,
  onSaveApiKey,
  onUpdateAiSettings,
  onTestConnection,
  onFetchModels,
  onComplete,
}) => {
  const [step, setStep] = useState<1 | 2>(1);
  const [apiKey, setApiKey] = useState('');
  const [testResult, setTestResult] = useState<TestConnectionResult | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const modelList =
    aiConfig.availableModels && aiConfig.availableModels.length > 0
      ? aiConfig.availableModels
      : GEMINI_MODEL_OPTIONS;

  const handleLoadModelsAndTest = async () => {
    setStatusMessage(null);
    setTestResult(null);
    const keyToUse = apiKey.trim() || undefined;

    if (!keyToUse && !aiConfig.hasApiKey) {
      setStatusMessage('Vui lòng dán Gemini API Key của bạn trước khi kiểm tra kết nối.');
      return;
    }

    const fetched = await onFetchModels(keyToUse);
    const targetModel = fetched.ok && fetched.recommendedModel
      ? fetched.recommendedModel
      : aiConfig.settings.model;

    const result = await onTestConnection({
      apiKey: keyToUse,
      model: targetModel,
    });
    setTestResult(result);
  };

  const handleSaveAndFinish = async () => {
    setStatusMessage(null);
    const trimmed = apiKey.trim();

    if (trimmed) {
      setSaving(true);
      try {
        const saved = await onSaveApiKey(trimmed);
        if (!saved.ok) {
          setStatusMessage(saved.error ?? 'Không thể lưu API Key.');
          return;
        }
      } finally {
        setSaving(false);
      }
    } else if (!aiConfig.hasApiKey) {
      setStatusMessage('Hãy nhập và lưu Gemini API Key, hoặc bấm "Thiết lập sau" để vào bảng điều khiển.');
      return;
    }

    await onComplete();
  };

  return (
    <div className="welcome-backdrop">
      <div className="welcome-card">
        <div className="welcome-header">
          <div className="brand-badge" aria-hidden="true">
            SA
          </div>
          <div>
            <h1 className="page-title" style={{ fontSize: 20 }}>
              Chào mừng đến với Screen AI Tester
            </h1>
            <p className="page-description">
              Trợ lý AI chụp màn hình Windows hoạt động độc lập ngoài trình duyệt.
            </p>
          </div>
          <span className="badge accent">Bước {step} / 2</span>
        </div>

        {step === 1 ? (
          <div className="welcome-body">
            <div className="welcome-feature-grid">
              <div className="welcome-feature-item">
                <strong>Chụp nhanh toàn hệ thống</strong>
                <p className="stat-subtext">
                  Nhấn <code>F8</code> / <code>M4</code> để chụp toàn màn hình, hoặc{' '}
                  <code>Shift+F8</code> / <code>M5</code> để khoanh vùng chọn và nhấn{' '}
                  <code>Enter</code>.
                </p>
              </div>
              <div className="welcome-feature-item">
                <strong>Chặn Back/Forward thông minh</strong>
                <p className="stat-subtext">
                  Chế độ Exclusive mặc định giúp bấm M4/M5 trên Chrome/Edge không bị nhảy trang.
                </p>
              </div>
              <div className="welcome-feature-item">
                <strong>Lớp phủ nổi luôn trên cùng</strong>
                <p className="stat-subtext">
                  Đáp án nổi lên không cướp focus, tự đóng sau 5 giây. Nhấn <code>F9</code>/
                  <code>M3</code> để đóng, <code>F10</code> để ẩn/hiện.
                </p>
              </div>
              <div className="welcome-feature-item">
                <strong>Chạy nền System Tray</strong>
                <p className="stat-subtext">
                  Đóng cửa sổ chính sẽ thu nhỏ vào khay hệ thống để bạn dùng liên tục mọi lúc.
                </p>
              </div>
            </div>

            <div className="alert-banner alert-neutral">
              <span>
                <strong>Thông báo quyền riêng tư:</strong> Screen AI Tester sử dụng{' '}
                <strong>Gemini API Key cá nhân</strong> của bạn. Ảnh chụp màn hình được gửi trực
                tiếp từ máy bạn tới Google Gemini API để phân tích, không qua máy chủ trung gian và{' '}
                <strong>không tự lưu ảnh hay lịch sử câu hỏi</strong> ra ổ cứng.
              </span>
            </div>

            <div className="welcome-footer">
              <button type="button" className="btn" onClick={() => void onComplete()}>
                Bỏ qua (Thiết lập sau)
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => setStep(2)}
              >
                Tiếp tục cấu hình API Key →
              </button>
            </div>
          </div>
        ) : (
          <div className="welcome-body">
            <div className="field-group">
              <span className="field-label">1. Dán Gemini API Key của bạn (Google AI Studio)</span>
              <input
                type="password"
                className="text-input"
                placeholder={
                  aiConfig.hasApiKey
                    ? `Đã lưu key (${aiConfig.maskedApiKey}) — nhập mới nếu muốn đổi`
                    : 'Dán API Key (AIza... hoặc AQ....)'
                }
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                autoComplete="off"
                spellCheck={false}
              />
              <span className="stat-subtext">
                API Key được mã hoá cục bộ bằng <strong>Windows DPAPI (safeStorage)</strong> và chỉ
                giải mã trong Main Process.
              </span>
            </div>

            <div className="field-group">
              <span className="field-label">2. Chọn mô hình AI</span>
              <select
                className="select-input"
                value={aiConfig.settings.model}
                onChange={(e) => void onUpdateAiSettings({ model: e.target.value })}
              >
                {modelList.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="btn-group">
              <button
                type="button"
                className="btn"
                disabled={testingConnection || loadingModels}
                onClick={() => void handleLoadModelsAndTest()}
              >
                {loadingModels || testingConnection
                  ? 'Đang tải mô hình & kiểm tra...'
                  : 'Tải mô hình & Kiểm tra kết nối'}
              </button>
            </div>

            {statusMessage && (
              <div className="alert-banner alert-error" role="alert">
                <span>{statusMessage}</span>
              </div>
            )}

            {testResult && (
              <div className={`test-result${testResult.ok ? ' ok' : ''}`} role="status">
                <strong>{testResult.ok ? 'Thành công:' : 'Chưa kết nối được:'}</strong>{' '}
                {testResult.message}
              </div>
            )}

            <div className="welcome-footer">
              <button type="button" className="btn" onClick={() => setStep(1)}>
                ← Quay lại
              </button>
              <div className="btn-group">
                <button type="button" className="btn" onClick={() => void onComplete()}>
                  Thiết lập sau
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={saving}
                  onClick={() => void handleSaveAndFinish()}
                >
                  {saving ? 'Đang lưu...' : 'Lưu & Vào Tổng quan'}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
