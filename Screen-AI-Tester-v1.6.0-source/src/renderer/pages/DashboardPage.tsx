import React, { useState } from 'react';
import {
  AI_PROVIDER_META,
  INPUT_ACTIONS,
  formatKeyboardLabel,
  formatMouseButtonLabel,
} from '../../shared/constants/defaults';
import type { AiConfigStatus, AiRequestSnapshot } from '../../shared/types/ai';
import type { AppInfo, DashboardStatus, PingResult } from '../../shared/types/app';
import type { InputRuntimeStatus, InputTriggeredEvent } from '../../shared/types/input';

interface DashboardPageProps {
  appInfo: AppInfo;
  status: DashboardStatus;
  assistantEnabled: boolean;
  onToggleAssistant: (enabled: boolean) => void;
  inputStatus: InputRuntimeStatus | null;
  aiConfig: AiConfigStatus | null;
  aiRequest: AiRequestSnapshot | null;
  lastTrigger: InputTriggeredEvent | null;
  onOpenInputSettings: () => void;
  onOpenAiConfig: () => void;
}

export const DashboardPage: React.FC<DashboardPageProps> = ({
  appInfo,
  status,
  assistantEnabled,
  onToggleAssistant,
  inputStatus,
  aiConfig,
  aiRequest,
  lastTrigger,
  onOpenInputSettings,
  onOpenAiConfig,
}) => {
  const [pingResult, setPingResult] = useState<PingResult | null>(null);
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [testing, setTesting] = useState(false);

  const handleQuickTest = async () => {
    setTesting(true);
    const started = performance.now();
    try {
      const result = await window.electronAPI.pingMain();
      setLatencyMs(Math.max(1, Math.round(performance.now() - started)));
      setPingResult(result);
    } catch (err) {
      setPingResult({
        ok: false,
        timestamp: Date.now(),
        message: err instanceof Error ? err.message : 'Lỗi kết nối IPC.',
      });
    } finally {
      setTesting(false);
    }
  };

  const liveMouseMode = inputStatus?.settings.mouseMode ?? status.mouseMode;
  const liveMouseEnabled = inputStatus?.settings.mouseEnabled ?? status.mouseEnabled;
  const liveApiStatus = aiConfig?.connectionStatus ?? status.apiStatus;
  const liveProvider =
    aiConfig?.settings.provider === 'claude'
      ? 'claude'
      : aiConfig?.settings.provider === 'custom'
      ? 'custom'
      : 'gemini';
  const liveProviderName = AI_PROVIDER_META[liveProvider].name;
  const liveFastModel =
    aiConfig?.settings.fastModel ??
    aiConfig?.settings.providerModeModels?.[liveProvider]?.fast ??
    aiConfig?.settings.model ??
    status.currentModel;
  const liveDeepModel =
    aiConfig?.settings.deepModel ??
    aiConfig?.settings.providerModeModels?.[liveProvider]?.deep ??
    aiConfig?.settings.model ??
    status.currentModel;

  const liveBindings = INPUT_ACTIONS.map((action) => {
    if (!inputStatus) {
      const fallback = status.bindings.find((b) => b.action === action.id);
      return {
        action: action.id,
        label: action.label,
        keyboard: fallback?.keyboard ?? 'Chưa gán',
        mouse: fallback?.mouse ?? 'Chưa gán',
      };
    }

    const kb = inputStatus.settings.bindings
      .filter((b) => b.action === action.id && b.type === 'keyboard')
      .map((b) => formatKeyboardLabel(b.code))
      .join(', ');
    const ms = inputStatus.settings.bindings
      .filter((b) => b.action === action.id && b.type === 'mouse')
      .map((b) => formatMouseButtonLabel(b.code))
      .join(', ');

    return {
      action: action.id,
      label: action.label,
      keyboard: kb || 'Chưa gán',
      mouse: liveMouseEnabled ? ms || 'Chưa gán' : 'Đã tắt chuột',
    };
  });

  return (
    <div className="page-container">
      <header className="page-header">
        <div>
          <h1 className="page-title">Tổng quan hệ thống</h1>
          <p className="page-description">
            Bật trợ lý rồi đóng cửa sổ để chạy ngầm — chỉ cần bấm nút chuột/phím tắt là tự tìm và
            hiện đáp án gọn ở góc phải màn hình.
          </p>
        </div>
        <button
          type="button"
          className={`btn${assistantEnabled ? ' btn-primary' : ''}`}
          onClick={() => onToggleAssistant(!assistantEnabled)}
        >
          <span
            className={`status-dot ${assistantEnabled ? 'success' : 'warning'}`}
            style={assistantEnabled ? { backgroundColor: '#ffffff' } : undefined}
            aria-hidden="true"
          />
          {assistantEnabled ? 'Đang BẬT (Nhấn để TẮT)' : 'Đang TẮT (Nhấn để BẬT)'}
        </button>
      </header>

      <section className="stats-grid" aria-label="Thông số nhanh">
        <div className="card">
          <div className="card-title-row">
            <span className="card-label">Kết nối {liveProviderName}</span>
            <button type="button" className="btn-inline" onClick={onOpenAiConfig}>
              Cấu hình
            </button>
          </div>
          <div className="stat-value">
            <span
              className={`status-dot ${
                liveApiStatus === 'connected'
                  ? 'success'
                  : liveApiStatus === 'error'
                  ? 'danger'
                  : 'warning'
              }`}
              aria-hidden="true"
            />
            <span>
              {liveApiStatus === 'connected'
                ? 'Đã sẵn sàng'
                : liveApiStatus === 'error'
                ? 'Lỗi kết nối'
                : 'Chưa cấu hình'}
            </span>
          </div>
          <span className="stat-subtext">
            Nhanh: <code>{liveFastModel}</code> · Sâu: <code>{liveDeepModel}</code>
          </span>
        </div>

        <div className="card">
          <span className="card-label">Hệ thống Phím &amp; Chuột</span>
          <div className="stat-value">
            <span
              className={`status-dot ${
                inputStatus?.mouseHookState === 'running'
                  ? 'success'
                  : inputStatus?.mouseHookState === 'error'
                  ? 'danger'
                  : 'warning'
              }`}
              aria-hidden="true"
            />
            <span>
              {inputStatus?.mouseHookState === 'running'
                ? 'Sẵn sàng toàn cục'
                : liveMouseEnabled
                ? 'Đang khởi động'
                : 'Chỉ dùng bàn phím'}
            </span>
          </div>
          <span className="stat-subtext">
            {lastTrigger
              ? `Gần nhất: ${lastTrigger.actionLabel} (${lastTrigger.displayLabel})`
              : 'Thử bấm F8, Shift+F8 hoặc M4/M5 ở bất kỳ ứng dụng nào.'}
          </span>
        </div>

        <div className="card">
          <span className="card-label">Màn hình phát hiện</span>
          <div className="stat-value">
            <span>{appInfo.displays.length} màn hình</span>
          </div>
          <span className="stat-subtext">
            {appInfo.displays[0]
              ? `${appInfo.displays[0].width}×${appInfo.displays[0].height} (Scale ${Math.round(
                  appInfo.displays[0].scaleFactor * 100
                )}%)`
              : 'Không xác định'}
          </span>
        </div>
      </section>

      {aiRequest && aiRequest.state !== 'idle' && (
        <section className="card">
          <div className="card-title-row">
            <h2 className="card-title">Trạng thái phân tích AI gần nhất</h2>
            <button type="button" className="btn-inline" onClick={onOpenAiConfig}>
              Xem chi tiết
            </button>
          </div>
          {aiRequest.state === 'success' && aiRequest.result ? (
            <div className="binding-row">
              <div>
                <div className="binding-action">
                  {aiRequest.result.success
                    ? `Đáp án: ${aiRequest.result.answer}`
                    : 'Không nhận diện được câu hỏi'}
                </div>
                <div className="stat-subtext">
                  {aiRequest.result.answer_content || aiRequest.result.explanation}
                </div>
              </div>
              <span className="badge accent">
                Độ tin cậy: {aiRequest.result.confidence.toFixed(2)}
              </span>
            </div>
          ) : (
            <div className="stat-subtext">
              {aiRequest.error ? aiRequest.error.message : aiRequest.stageText}
            </div>
          )}
        </section>
      )}

      <section className="two-col-grid">
        <div className="card">
          <div className="card-title-row">
            <h2 className="card-title">Phím tắt bàn phím hiện tại</h2>
            <button type="button" className="btn-inline" onClick={onOpenInputSettings}>
              Tuỳ chỉnh
            </button>
          </div>
          <div className="binding-list">
            {liveBindings.map((item) => (
              <div key={item.action} className="binding-row">
                <span className="binding-action">{item.label}</span>
                <kbd className={`kbd-badge${item.keyboard === 'Chưa gán' ? ' muted' : ''}`}>
                  {item.keyboard}
                </kbd>
              </div>
            ))}
          </div>
        </div>

        <div className="card">
          <div className="card-title-row">
            <h2 className="card-title">Nút chuột toàn cục hiện tại</h2>
            <span className="badge">
              {!liveMouseEnabled
                ? 'Đã tắt'
                : liveMouseMode === 'exclusive'
                ? 'Chế độ Exclusive'
                : 'Chế độ Pass-through'}
            </span>
          </div>
          <div className="binding-list">
            {liveBindings.map((item) => (
              <div key={item.action} className="binding-row">
                <span className="binding-action">{item.label}</span>
                <kbd
                  className={`kbd-badge${
                    item.mouse === 'Chưa gán' || item.mouse === 'Đã tắt chuột' ? ' muted' : ''
                  }`}
                >
                  {item.mouse}
                </kbd>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="card">
        <div className="card-title-row">
          <div>
            <h2 className="card-title">Kiểm tra nhanh (Quick Test)</h2>
            <p className="page-description">
              Kiểm chứng luồng IPC bảo mật giữa Giao diện (Renderer) và Tiến trình chính (Main Process).
            </p>
          </div>
          <button
            type="button"
            className="btn btn-primary"
            onClick={handleQuickTest}
            disabled={testing}
          >
            {testing ? 'Đang kiểm tra...' : 'Kiểm tra kết nối IPC'}
          </button>
        </div>

        {pingResult && (
          <div className={`test-result${pingResult.ok ? ' ok' : ''}`} role="status">
            <strong>{pingResult.ok ? 'Thành công' : 'Thất bại'}:</strong> {pingResult.message}
            {latencyMs !== null && pingResult.ok ? ` (Độ trễ: ~${latencyMs} ms)` : ''}
          </div>
        )}
      </section>
    </div>
  );
};
