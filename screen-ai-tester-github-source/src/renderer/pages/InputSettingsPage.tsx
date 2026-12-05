import React, { useEffect, useState } from 'react';
import {
  INPUT_ACTIONS,
  formatKeyboardLabel,
  formatMouseButtonLabel,
  getActionLabel,
} from '../../shared/constants/defaults';
import type { InputActionId, MouseInputMode } from '../../shared/types/app';
import type {
  InputDeviceType,
  InputMutationResult,
  InputRuntimeStatus,
  InputTriggeredEvent,
  MouseCapturedEvent,
  MouseTestEvent,
} from '../../shared/types/input';

interface InputSettingsPageProps {
  status: InputRuntimeStatus | null;
  triggerLogs: InputTriggeredEvent[];
  mouseTestLogs: MouseTestEvent[];
  lastCapturedMouse: MouseCapturedEvent | null;
  onSaveBinding: (payload: {
    action: InputActionId;
    type: InputDeviceType;
    code: string;
    replaceBindingId?: string;
  }) => Promise<InputMutationResult>;
  onRemoveBinding: (bindingId: string) => Promise<InputMutationResult>;
  onSetMouseConfig: (payload: {
    mouseEnabled?: boolean;
    mouseMode?: MouseInputMode;
  }) => Promise<InputMutationResult>;
  onResetDefaults: (scope: 'all' | 'keyboard' | 'mouse') => Promise<InputMutationResult>;
  onClearLogs: () => void;
  onClearCapturedMouse: () => void;
}

interface CaptureSession {
  action: InputActionId;
  type: InputDeviceType;
  replaceBindingId?: string;
}

function keyboardEventToAccelerator(e: KeyboardEvent): string | null {
  const ignoredKeys = new Set(['Control', 'Shift', 'Alt', 'Meta', 'OS', 'Dead', 'Unidentified']);
  if (ignoredKeys.has(e.key)) {
    return null;
  }

  const modifiers: string[] = [];
  if (e.ctrlKey) modifiers.push('Control');
  if (e.altKey) modifiers.push('Alt');
  if (e.shiftKey) modifiers.push('Shift');

  let mainKey = '';
  if (/^F([1-9]|1[0-9]|2[0-4])$/i.test(e.key)) {
    mainKey = e.key.toUpperCase();
  } else if (e.code.startsWith('Key') && e.code.length === 4) {
    mainKey = e.code.slice(3).toUpperCase();
  } else if (e.code.startsWith('Digit') && e.code.length === 6) {
    mainKey = e.code.slice(5);
  } else if (e.key === ' ') {
    mainKey = 'Space';
  } else if (e.key === 'ArrowUp') {
    mainKey = 'Up';
  } else if (e.key === 'ArrowDown') {
    mainKey = 'Down';
  } else if (e.key === 'ArrowLeft') {
    mainKey = 'Left';
  } else if (e.key === 'ArrowRight') {
    mainKey = 'Right';
  } else if (
    ['Insert', 'Delete', 'Home', 'End', 'PageUp', 'PageDown', 'Tab', 'Backspace', 'Enter'].includes(
      e.key
    )
  ) {
    mainKey = e.key;
  } else if (e.key.length === 1) {
    mainKey = e.key.toUpperCase();
  }

  if (!mainKey) {
    return null;
  }

  // Prevent accidentally binding bare typing letters/numbers without modifiers
  const isFunctionKey = /^F([1-9]|1[0-9]|2[0-4])$/.test(mainKey);
  if (!isFunctionKey && modifiers.length === 0) {
    return null;
  }

  return [...modifiers, mainKey].join('+');
}

function formatTime(ts: number): string {
  return new Date(ts).toLocaleTimeString('vi-VN', { hour12: false });
}

export const InputSettingsPage: React.FC<InputSettingsPageProps> = ({
  status,
  triggerLogs,
  mouseTestLogs,
  lastCapturedMouse,
  onSaveBinding,
  onRemoveBinding,
  onSetMouseConfig,
  onResetDefaults,
  onClearLogs,
  onClearCapturedMouse,
}) => {
  const [captureSession, setCaptureSession] = useState<CaptureSession | null>(null);
  const [detectedCode, setDetectedCode] = useState<string>('');
  const [detectedLabel, setDetectedLabel] = useState<string>('');
  const [feedback, setFeedback] = useState<{ kind: 'error' | 'ok'; text: string } | null>(null);
  const [testModeActive, setTestModeActive] = useState(false);

  // Sync mouse capture mode & keyboard pause with Main Process
  useEffect(() => {
    if (!window.electronAPI) return;

    if (captureSession?.type === 'mouse') {
      void window.electronAPI.setMouseCaptureMode(true);
      void window.electronAPI.setKeyboardPaused(false);
    } else if (captureSession?.type === 'keyboard') {
      void window.electronAPI.setMouseCaptureMode(false);
      void window.electronAPI.setKeyboardPaused(true);
    } else {
      void window.electronAPI.setMouseCaptureMode(false);
      void window.electronAPI.setKeyboardPaused(false);
    }

    return () => {
      if (window.electronAPI) {
        void window.electronAPI.setMouseCaptureMode(false);
        void window.electronAPI.setKeyboardPaused(false);
      }
    };
  }, [captureSession]);

  // Sync mouse test mode with Main Process
  useEffect(() => {
    if (!window.electronAPI) return;
    void window.electronAPI.setMouseTestMode(testModeActive);
    return () => {
      if (window.electronAPI) {
        void window.electronAPI.setMouseTestMode(false);
      }
    };
  }, [testModeActive]);

  // Listen for captured mouse button from Win32 hook
  useEffect(() => {
    if (captureSession?.type === 'mouse' && lastCapturedMouse) {
      setDetectedCode(lastCapturedMouse.button);
      setDetectedLabel(lastCapturedMouse.displayLabel);
    }
  }, [captureSession, lastCapturedMouse]);

  // Listen for keyboard combo when recording keyboard shortcut
  useEffect(() => {
    if (captureSession?.type !== 'keyboard') return;

    const onKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();

      if (e.key === 'Escape' && !e.ctrlKey && !e.altKey && !e.shiftKey) {
        setCaptureSession(null);
        setDetectedCode('');
        setDetectedLabel('');
        return;
      }

      const acc = keyboardEventToAccelerator(e);
      if (acc) {
        setDetectedCode(acc);
        setDetectedLabel(formatKeyboardLabel(acc));
      } else {
        setFeedback({
          kind: 'error',
          text: 'Hãy bấm phím chức năng (F1–F24) hoặc kết hợp Ctrl / Alt / Shift + phím khác.',
        });
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [captureSession]);

  if (!status) {
    return (
      <div className="page-container">
        <div className="card">
          <h2 className="card-title">Đang tải hệ thống Phím tắt &amp; Chuột...</h2>
        </div>
      </div>
    );
  }

  const startCapture = (
    action: InputActionId,
    type: InputDeviceType,
    replaceBindingId?: string
  ) => {
    setFeedback(null);
    setDetectedCode('');
    setDetectedLabel('');
    onClearCapturedMouse();
    setCaptureSession({ action, type, replaceBindingId });
  };

  const cancelCapture = () => {
    setCaptureSession(null);
    setDetectedCode('');
    setDetectedLabel('');
    onClearCapturedMouse();
  };

  const confirmCapture = async () => {
    if (!captureSession || !detectedCode) return;

    const res = await onSaveBinding({
      action: captureSession.action,
      type: captureSession.type,
      code: detectedCode,
      replaceBindingId: captureSession.replaceBindingId,
    });

    if (res.ok) {
      setFeedback({
        kind: 'ok',
        text: `Đã lưu gán "${detectedLabel}" cho chức năng "${getActionLabel(
          captureSession.action
        )}".`,
      });
      cancelCapture();
    } else {
      setFeedback({
        kind: 'error',
        text: res.error ?? 'Không thể lưu gán phím/chuột này.',
      });
    }
  };

  const handleRemove = async (bindingId: string) => {
    setFeedback(null);
    const res = await onRemoveBinding(bindingId);
    if (res.ok) {
      setFeedback({ kind: 'ok', text: 'Đã gỡ gán phím/nút chuột.' });
    }
  };

  const handleReset = async (scope: 'all' | 'keyboard' | 'mouse') => {
    setFeedback(null);
    cancelCapture();
    await onResetDefaults(scope);
    const scopeName =
      scope === 'all' ? 'toàn bộ phím & chuột' : scope === 'keyboard' ? 'bàn phím' : 'chuột';
    setFeedback({ kind: 'ok', text: `Đã khôi phục mặc định cho ${scopeName}.` });
  };

  const hookBadgeText =
    status.mouseHookState === 'running'
      ? 'Win32 Hook: Đang chạy'
      : status.mouseHookState === 'starting'
      ? 'Win32 Hook: Đang khởi động...'
      : status.mouseHookState === 'error'
      ? 'Win32 Hook: Lỗi'
      : 'Chuột toàn cục: Đang tắt';

  const hookDotClass =
    status.mouseHookState === 'running'
      ? 'success'
      : status.mouseHookState === 'error'
      ? 'danger'
      : 'warning';

  return (
    <div className="page-container">
      <header className="page-header">
        <div>
          <h1 className="page-title">Phím tắt &amp; Nút chuột toàn cục</h1>
          <p className="page-description">
            Quản lý tập trung phím bàn phím và nút chuột (M4/M5/M3) hoạt động ngay cả khi đang dùng
            Chrome, Edge, VS Code hay đọc PDF.
          </p>
        </div>
        <div className="header-actions">
          <span className="badge">
            <span className={`status-dot ${hookDotClass}`} aria-hidden="true" />
            {hookBadgeText}
          </span>
        </div>
      </header>

      {feedback && (
        <div
          className={`alert-banner ${feedback.kind === 'error' ? 'alert-error' : 'alert-ok'}`}
          role="status"
        >
          <span>{feedback.text}</span>
          <button
            type="button"
            className="btn-link"
            onClick={() => setFeedback(null)}
            aria-label="Đóng thông báo"
          >
            Đóng
          </button>
        </div>
      )}

      {status.mouseHookState === 'error' && status.mouseHookError && (
        <div className="alert-banner alert-error" role="alert">
          <span>
            <strong>Lỗi Mouse Hook:</strong> {status.mouseHookError}
          </span>
        </div>
      )}

      {/* Interactive Capture Box when Binding Keyboard or Mouse */}
      {captureSession && (
        <section className="card capture-panel" aria-live="polite">
          <div className="card-title-row">
            <div>
              <h2 className="card-title">
                {captureSession.type === 'mouse'
                  ? `Đang lắng nghe nút chuột cho: ${getActionLabel(captureSession.action)}`
                  : `Đang ghi phím tắt cho: ${getActionLabel(captureSession.action)}`}
              </h2>
              <p className="page-description">
                {captureSession.type === 'mouse'
                  ? 'Hãy nhấn nút chuột bạn muốn gán (M4, M5, chuột giữa M3, chuột phải hoặc cuộn chuột). Trong lúc gán, M4/M5 được tự động chặn để không làm trình duyệt nhảy trang.'
                  : 'Hãy bấm phím chức năng (VD: F8, Shift + F8, Ctrl + Shift + S). Nhấn Esc để huỷ.'}
              </p>
            </div>
            <span className="badge accent">Đang chờ tín hiệu...</span>
          </div>

          <div className="capture-preview-box">
            {detectedLabel ? (
              <div className="capture-detected">
                <span className="card-label">Đã nhận diện</span>
                <kbd className="kbd-badge kbd-large">{detectedLabel}</kbd>
              </div>
            ) : (
              <span className="stat-subtext">
                {captureSession.type === 'mouse'
                  ? 'Chưa có nút chuột nào được nhấn...'
                  : 'Chưa có tổ hợp phím nào được bấm...'}
              </span>
            )}
          </div>

          {captureSession.type === 'mouse' &&
            (detectedCode === 'LMB' || detectedCode === 'RMB') && (
              <p className="warning-note">
                Lưu ý an toàn: Chuột trái (LMB) và Chuột phải (RMB) sẽ luôn giữ nguyên cú click gốc
                ngay cả khi bật chế độ Exclusive để tránh khoá thao tác trên Windows.
              </p>
            )}

          <div className="capture-actions-row">
            {captureSession.type === 'mouse' && (
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => {
                  setDetectedCode('LMB');
                  setDetectedLabel(formatMouseButtonLabel('LMB'));
                }}
              >
                Chọn Chuột trái (LMB)
              </button>
            )}
            <div className="capture-actions-right">
              <button type="button" className="btn" onClick={cancelCapture}>
                Huỷ
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={!detectedCode}
                onClick={() => void confirmCapture()}
              >
                Xác nhận &amp; Lưu
              </button>
            </div>
          </div>
        </section>
      )}

      {/* Mouse Integration & Exclusive / Pass-through Mode */}
      <section className="card">
        <div className="card-title-row">
          <div>
            <h2 className="card-title">Cấu hình Chuột toàn cục (M4 / M5 / M3)</h2>
            <p className="page-description">
              Tích hợp Windows Low-Level Mouse Hook để bắt nút chuột hông trên mọi ứng dụng mà không
              cần chuột gaming.
            </p>
          </div>
          <label className="switch-label">
            <input
              type="checkbox"
              checked={status.settings.mouseEnabled}
              onChange={(e) => void onSetMouseConfig({ mouseEnabled: e.target.checked })}
            />
            <span>{status.settings.mouseEnabled ? 'Đang bật' : 'Đã tắt'}</span>
          </label>
        </div>

        <div className="mode-grid">
          <button
            type="button"
            className={`mode-card${status.settings.mouseMode === 'exclusive' ? ' active' : ''}`}
            disabled={!status.settings.mouseEnabled}
            onClick={() => void onSetMouseConfig({ mouseMode: 'exclusive' })}
          >
            <div className="mode-card-header">
              <strong>Exclusive Mode (Độc quyền — Mặc định)</strong>
              {status.settings.mouseMode === 'exclusive' && (
                <span className="badge accent">Đang chọn</span>
              )}
            </div>
            <p className="stat-subtext">
              Chặn hành vi gốc của các nút đã gán. Khi bấm M4/M5 trên Chrome hoặc Edge, trình duyệt
              sẽ <strong>không bị Back / Forward</strong> mà chỉ thực thi lệnh của Screen AI Tester.
            </p>
          </button>

          <button
            type="button"
            className={`mode-card${status.settings.mouseMode === 'passthrough' ? ' active' : ''}`}
            disabled={!status.settings.mouseEnabled}
            onClick={() => void onSetMouseConfig({ mouseMode: 'passthrough' })}
          >
            <div className="mode-card-header">
              <strong>Pass-through Mode (Cho đi qua)</strong>
              {status.settings.mouseMode === 'passthrough' && (
                <span className="badge accent">Đang chọn</span>
              )}
            </div>
            <p className="stat-subtext">
              Vẫn nhận diện nút chuột để kích hoạt Screen AI Tester nhưng{' '}
              <strong>giữ nguyên hành vi gốc</strong> của Windows và trình duyệt.
            </p>
          </button>
        </div>
      </section>

      {/* Unified Bindings Matrix per Action */}
      <section className="card">
        <div className="card-title-row">
          <div>
            <h2 className="card-title">Bảng gán phím &amp; chuột hợp nhất</h2>
            <p className="page-description">
              Mỗi chức năng có thể gán đồng thời cả phím bàn phím và nút chuột. Hệ thống tự động
              chặn trùng lặp và lưu bền vững sau khi khởi động lại.
            </p>
          </div>
          <div className="btn-group">
            <button type="button" className="btn btn-sm" onClick={() => void handleReset('keyboard')}>
              Mặc định phím
            </button>
            <button type="button" className="btn btn-sm" onClick={() => void handleReset('mouse')}>
              Mặc định chuột
            </button>
            <button type="button" className="btn btn-sm" onClick={() => void handleReset('all')}>
              Đặt lại tất cả
            </button>
          </div>
        </div>

        <div className="action-binding-list">
          {INPUT_ACTIONS.map((actionMeta) => {
            const kbItems = status.settings.bindings.filter(
              (b) => b.action === actionMeta.id && b.type === 'keyboard'
            );
            const msItems = status.settings.bindings.filter(
              (b) => b.action === actionMeta.id && b.type === 'mouse'
            );

            return (
              <div key={actionMeta.id} className="action-card">
                <div className="action-card-info">
                  <div className="binding-action">{actionMeta.label}</div>
                  <div className="stat-subtext">{actionMeta.description}</div>
                </div>

                <div className="action-card-columns">
                  {/* Keyboard Column */}
                  <div className="device-column">
                    <div className="device-column-header">
                      <span className="card-label">Bàn phím</span>
                      <button
                        type="button"
                        className="btn-inline"
                        onClick={() => startCapture(actionMeta.id, 'keyboard')}
                      >
                        + Thêm phím
                      </button>
                    </div>

                    <div className="chip-list">
                      {kbItems.length === 0 && (
                        <span className="stat-subtext">Chưa gán phím tắt</span>
                      )}
                      {kbItems.map((b) => {
                        const reg = status.registrationStatuses[b.id];
                        const hasErr = reg && !reg.registered;
                        return (
                          <div
                            key={b.id}
                            className={`binding-chip${hasErr ? ' chip-error' : ''}`}
                            title={reg?.error}
                          >
                            <kbd className="chip-code">{formatKeyboardLabel(b.code)}</kbd>
                            {hasErr && <span className="chip-warn">Lỗi đăng ký</span>}
                            <button
                              type="button"
                              className="chip-action"
                              onClick={() => startCapture(actionMeta.id, 'keyboard', b.id)}
                            >
                              Đổi
                            </button>
                            <button
                              type="button"
                              className="chip-action danger"
                              onClick={() => void handleRemove(b.id)}
                              aria-label={`Gỡ ${b.code}`}
                            >
                              Gỡ
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Mouse Column */}
                  <div className="device-column">
                    <div className="device-column-header">
                      <span className="card-label">Nút chuột</span>
                      <button
                        type="button"
                        className="btn-inline"
                        disabled={!status.settings.mouseEnabled}
                        onClick={() => startCapture(actionMeta.id, 'mouse')}
                      >
                        + Gán chuột (Bind)
                      </button>
                    </div>

                    <div className="chip-list">
                      {msItems.length === 0 && (
                        <span className="stat-subtext">Chưa gán nút chuột</span>
                      )}
                      {msItems.map((b) => (
                        <div key={b.id} className="binding-chip">
                          <kbd className="chip-code">{formatMouseButtonLabel(b.code)}</kbd>
                          <button
                            type="button"
                            className="chip-action"
                            disabled={!status.settings.mouseEnabled}
                            onClick={() => startCapture(actionMeta.id, 'mouse', b.id)}
                          >
                            Đổi
                          </button>
                          <button
                            type="button"
                            className="chip-action danger"
                            onClick={() => void handleRemove(b.id)}
                            aria-label={`Gỡ ${b.code}`}
                          >
                            Gỡ
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Live Tester & Global Event Monitor */}
      <section className="two-col-grid">
        <div className="card">
          <div className="card-title-row">
            <div>
              <h2 className="card-title">Kiểm tra nút chuột (Test Mouse Input)</h2>
              <p className="stat-subtext">
                Bật chế độ này rồi bấm thử M4, M5, M3 hoặc cuộn chuột ở bất kỳ đâu.
              </p>
            </div>
            <button
              type="button"
              className={`btn btn-sm${testModeActive ? ' btn-primary' : ''}`}
              onClick={() => setTestModeActive((v) => !v)}
            >
              {testModeActive ? 'Đang kiểm tra (Tắt)' : 'Bật Test Chuột'}
            </button>
          </div>

          <div className="log-list">
            {mouseTestLogs.length === 0 ? (
              <div className="log-empty">
                {testModeActive
                  ? 'Hãy nhấn bất kỳ nút chuột nào (M4, M5, M3...) để xem tín hiệu trực tiếp.'
                  : 'Nhấn "Bật Test Chuột" để kiểm tra phần cứng chuột của bạn.'}
              </div>
            ) : (
              mouseTestLogs.map((ev, idx) => (
                <div key={`${ev.timestamp}-${idx}`} className="log-row">
                  <div>
                    <strong>{ev.displayLabel}</strong>
                    {ev.matchedAction && (
                      <span className="stat-subtext"> → {getActionLabel(ev.matchedAction)}</span>
                    )}
                  </div>
                  <div className="log-meta">
                    <span className={`badge${ev.swallowed ? ' accent' : ''}`}>
                      {ev.swallowed ? 'Đã chặn gốc' : 'Đi qua'}
                    </span>
                    <span className="log-time">{formatTime(ev.timestamp)}</span>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="card">
          <div className="card-title-row">
            <div>
              <h2 className="card-title">Nhật ký kích hoạt toàn cục</h2>
              <p className="stat-subtext">
                Thử thu nhỏ hoặc chuyển sang Chrome/VS Code rồi bấm F8, Shift+F8, M4, M5.
              </p>
            </div>
            <button type="button" className="btn btn-sm" onClick={onClearLogs}>
              Xoá nhật ký
            </button>
          </div>

          <div className="log-list">
            {triggerLogs.length === 0 ? (
              <div className="log-empty">
                Chưa có sự kiện nào. Bấm F8, F9, F10 hoặc M4/M5/M3 để kiểm chứng!
              </div>
            ) : (
              triggerLogs.map((ev, idx) => (
                <div key={`${ev.timestamp}-${idx}`} className="log-row">
                  <div>
                    <strong>{ev.actionLabel}</strong>
                    <div className="stat-subtext">
                      {ev.source === 'keyboard' ? 'Bàn phím' : 'Chuột'}: {ev.displayLabel}
                    </div>
                  </div>
                  <div className="log-meta">
                    {ev.source === 'mouse' && (
                      <span className={`badge${ev.swallowed ? ' accent' : ''}`}>
                        {ev.swallowed ? 'Exclusive' : 'Pass-through'}
                      </span>
                    )}
                    <span className="log-time">{formatTime(ev.timestamp)}</span>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </section>
    </div>
  );
};
