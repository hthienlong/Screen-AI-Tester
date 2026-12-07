import React, { useEffect, useState } from 'react';
import ReactDOM from 'react-dom/client';
import { QUESTION_TYPE_LABELS } from '../shared/constants/defaults';
import type { OverlayStatePayload } from '../shared/types/overlay';

const OverlayApp: React.FC = () => {
  const [payload, setPayload] = useState<OverlayStatePayload | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let active = true;

    async function init() {
      if (!window.electronAPI) return;
      const initial = await window.electronAPI.getOverlayState();
      if (active) {
        setPayload(initial);
      }
    }

    void init();

    if (!window.electronAPI) {
      return () => {
        active = false;
      };
    }

    const unsub = window.electronAPI.onOverlayStateUpdated((next) => {
      setPayload(next);
    });

    return () => {
      active = false;
      unsub();
    };
  }, []);

  // Keep <meta name="color-scheme"> synced with app theme
  useEffect(() => {
    if (!payload) return;
    const meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
    if (meta) {
      meta.content = payload.theme === 'system' ? 'light dark' : payload.theme;
    }
  }, [payload?.theme]);

  if (!payload) {
    return null;
  }

  const { snapshot, settings, pinned, remainingMs, totalAutoDismissMs } = payload;
  const result = snapshot.result;
  const isBusy = snapshot.state === 'capturing' || snapshot.state === 'processing';
  const modeLabel = snapshot.analysisMode === 'deep' ? 'Sâu' : snapshot.analysisMode === 'fast' ? 'Nhanh' : null;
  const shortModel = snapshot.model ? snapshot.model.replace(/^gemini-/i, '') : null;
  const metaCompact = [
    modeLabel,
    shortModel,
    snapshot.quotaSummary ? `${snapshot.quotaSummary.used}/${snapshot.quotaSummary.limit}` : null,
  ]
    .filter(Boolean)
    .join(' · ');

  const handleCopy = async () => {
    if (!result) return;
    const text =
      result.answer_content && result.answer_content !== result.answer
        ? `${result.answer} — ${result.answer_content}`
        : result.answer || result.explanation;
    if (!text) return;
    await window.electronAPI.copyOverlayText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1400);
  };

  const handleTogglePin = () => {
    void window.electronAPI.setOverlayPinned(!pinned);
  };

  const handleClose = () => {
    if (isBusy) {
      void window.electronAPI.cancelActiveRequest();
    } else {
      void window.electronAPI.dismissOverlay();
    }
  };

  const handleRetry = () => {
    void window.electronAPI.retryLastRequest();
  };

  const remainingSeconds = remainingMs !== null ? Math.max(1, Math.ceil(remainingMs / 1000)) : null;
  const progressPct =
    remainingMs !== null && totalAutoDismissMs && totalAutoDismissMs > 0
      ? Math.max(0, Math.min(100, (remainingMs / totalAutoDismissMs) * 100))
      : 0;

  const handleContextDismiss = (e: React.MouseEvent) => {
    e.preventDefault();
    handleClose();
  };

  // Ultra-compact Minimal Corner Mode (only subtle answer text; right-click hides immediately)
  if (settings.minimalMode) {
    return (
      <div
        className="ov-mini"
        onContextMenu={handleContextDismiss}
        title="Nhấn chuột phải để tắt nhanh"
      >
        <div className="ov-mini-content">
          <div className="ov-mini-text">
            {isBusy && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <div className="ov-spinner" style={{ width: 15, height: 15, borderWidth: 2 }} />
                <span className="ov-mini-sub">
                  {metaCompact ? `Đang tìm (${metaCompact})...` : 'Đang tìm đáp án...'}
                </span>
              </div>
            )}

            {snapshot.state === 'error' && snapshot.error && (
              <div>
                <div className="ov-mini-error">{snapshot.error.message}</div>
                {snapshot.canRetry && (
                  <button
                    type="button"
                    className="ov-icon-btn active"
                    style={{ marginTop: 4 }}
                    onClick={handleRetry}
                  >
                    Thử lại
                  </button>
                )}
              </div>
            )}

            {snapshot.state === 'success' && result && (
              <>
                {result.success ? (
                  <div className="ov-mini-answer-row">
                    <span className="ov-mini-answer">{result.answer}</span>
                    {result.answer_content && result.answer_content !== result.answer && (
                      <span className="ov-mini-sub">{result.answer_content}</span>
                    )}
                  </div>
                ) : (
                  <div className="ov-mini-error">Không nhận diện được câu hỏi.</div>
                )}

                {(metaCompact || snapshot.fallbackNotice) && (
                  <div className="ov-mini-meta">
                    {metaCompact}
                    {snapshot.fallbackNotice ? ` · ↪ ${snapshot.fallbackNotice}` : ''}
                  </div>
                )}

                {settings.showExplanation && result.explanation && (
                  <div className="ov-mini-explain">{result.explanation}</div>
                )}
              </>
            )}
          </div>

          <div className="ov-mini-actions">
            {snapshot.state === 'success' && result?.success && (
              <button
                type="button"
                className="ov-icon-btn"
                onClick={() => void handleCopy()}
                title="Sao chép đáp án"
              >
                {copied ? '✓' : 'Chép'}
              </button>
            )}
            <button
              type="button"
              className="ov-icon-btn"
              onClick={handleClose}
              title="Đóng (F9 / M3)"
              aria-label="Đóng"
            >
              ✕
            </button>
          </div>
        </div>

        <div className="ov-mini-bar">
          {remainingMs !== null && totalAutoDismissMs !== null && !pinned && (
            <div className="ov-mini-bar-fill" style={{ width: `${progressPct}%` }} />
          )}
        </div>
      </div>
    );
  }

  // Standard Detailed Card Mode (right-click also dismisses cleanly)
  return (
    <div className="ov-shell" onContextMenu={handleContextDismiss}>
      <header className="ov-header">
        <div className="ov-brand">
          <span className="ov-dot" aria-hidden="true" />
          <span>{metaCompact ? metaCompact : 'SCREEN AI TESTER'}</span>
        </div>

        <div className="ov-header-right">
          {snapshot.state === 'success' && result && settings.showConfidence && (
            <span
              className="ov-conf"
              title="Độ tin cậy ước lượng của AI (không phải xác suất thống kê tuyệt đối)"
            >
              {result.confidence.toFixed(2)}
            </span>
          )}
          {snapshot.state === 'success' && result?.success && (
            <button
              type="button"
              className="ov-icon-btn"
              onClick={() => void handleCopy()}
              title="Sao chép đáp án"
            >
              {copied ? 'Đã chép' : 'Chép'}
            </button>
          )}
          {snapshot.state === 'success' && (
            <button
              type="button"
              className={`ov-icon-btn${pinned ? ' active' : ''}`}
              onClick={handleTogglePin}
              title={pinned ? 'Bỏ ghim để bật lại tự đóng' : 'Ghim cửa sổ (tạm dừng tự đóng)'}
            >
              {pinned ? 'Đã ghim' : 'Ghim'}
            </button>
          )}
          <button
            type="button"
            className="ov-icon-btn"
            onClick={handleClose}
            title="Đóng (F9 / M3)"
            aria-label="Đóng lớp phủ"
          >
            ✕
          </button>
        </div>
      </header>

      <main className="ov-body">
        {isBusy && (
          <div className="ov-loading" role="status">
            <div className="ov-spinner" aria-hidden="true" />
            <div>
              <div style={{ fontWeight: 600, fontSize: 13.5 }}>{snapshot.stageText}</div>
              <div style={{ fontSize: 12, color: 'var(--ov-muted)', marginTop: 4 }}>
                {snapshot.model ? `Mô hình: ${snapshot.model}` : 'Đang xử lý...'}
              </div>
            </div>
            <button type="button" className="ov-btn" onClick={handleClose}>
              Huỷ (F9 / M3)
            </button>
          </div>
        )}

        {snapshot.state === 'error' && snapshot.error && (
          <div>
            <div className="ov-section-label">Thông báo lỗi ({snapshot.error.code})</div>
            <div className="ov-error-box" role="alert">
              {snapshot.error.message}
            </div>
            <div className="ov-actions-row">
              {snapshot.canRetry && (
                <button type="button" className="ov-btn primary" onClick={handleRetry}>
                  Thử lại
                </button>
              )}
              <button type="button" className="ov-btn" onClick={handleClose}>
                Đóng
              </button>
            </div>
          </div>
        )}

        {snapshot.state === 'success' && result && (
          <>
            {snapshot.fallbackNotice && (
              <div className="ov-fallback-note">↪ {snapshot.fallbackNotice}</div>
            )}
            {result.question && (
              <div>
                <div className="ov-section-label">
                  Câu hỏi · {QUESTION_TYPE_LABELS[result.question_type]}
                </div>
                <div className="ov-question">{result.question}</div>
              </div>
            )}

            {result.success ? (
              <div className="ov-answer-card">
                <div className="ov-section-label">Đáp án</div>
                <div className="ov-answer-main">{result.answer}</div>
                {result.answer_content && result.answer_content !== result.answer && (
                  <div className="ov-answer-sub">{result.answer_content}</div>
                )}
              </div>
            ) : (
              <div className="ov-error-box">
                Không nhận diện được câu hỏi rõ ràng trong ảnh chụp.
              </div>
            )}

            {settings.showExplanation && result.explanation && (
              <div>
                <div className="ov-section-label">Giải thích</div>
                <div className="ov-explanation">{result.explanation}</div>
              </div>
            )}
          </>
        )}
      </main>

      <footer className="ov-footer">
        <div className="ov-footer-row">
          <span>
            {isBusy
              ? 'Đang phân tích...'
              : snapshot.state === 'error'
              ? 'Gặp lỗi · Có thể bấm Thử lại'
              : pinned
              ? 'Đã ghim (tạm dừng tự đóng)'
              : remainingSeconds !== null
              ? `Tự đóng sau: ${remainingSeconds}s`
              : settings.autoDismissEnabled
              ? 'Đang xem kết quả'
              : 'Đã tắt tự động đóng'}
          </span>
          <span>F9 / M3: Đóng · F10: Ẩn/Hiện</span>
        </div>

        {remainingMs !== null && totalAutoDismissMs !== null && !pinned && (
          <div className="ov-progress-track">
            <div className="ov-progress-fill" style={{ width: `${progressPct}%` }} />
          </div>
        )}
      </footer>
    </div>
  );
};

const rootEl = document.getElementById('overlay-root');
if (rootEl) {
  ReactDOM.createRoot(rootEl).render(<OverlayApp />);
}
