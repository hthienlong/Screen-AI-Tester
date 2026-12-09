import React, { useState } from 'react';
import type { OverlayPositionPreset, OverlaySettings } from '../../shared/types/overlay';

interface OverlaySettingsPageProps {
  settings: OverlaySettings | null;
  onUpdateSettings: (patch: Partial<OverlaySettings>) => Promise<OverlaySettings>;
  onResetSettings: () => Promise<OverlaySettings>;
  onShowDemo: () => Promise<void>;
  onToggleOverlay: () => Promise<void>;
  onTestNotification: () => Promise<{ ok: boolean; error?: string }>;
}

const POSITION_OPTIONS: { id: OverlayPositionPreset; label: string }[] = [
  { id: 'top-right', label: 'Góc trên phải (Mặc định)' },
  { id: 'top-left', label: 'Góc trên trái' },
  { id: 'bottom-right', label: 'Góc dưới phải' },
  { id: 'bottom-left', label: 'Góc dưới trái' },
  { id: 'custom', label: 'Vị trí tuỳ chỉnh (kéo thả trực tiếp)' },
];

export const OverlaySettingsPage: React.FC<OverlaySettingsPageProps> = ({
  settings,
  onUpdateSettings,
  onResetSettings,
  onShowDemo,
  onToggleOverlay,
  onTestNotification,
}) => {
  const [toastMsg, setToastMsg] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  if (!settings) {
    return (
      <div className="page-container">
        <div className="card">
          <h2 className="card-title">Đang tải cài đặt Lớp phủ nổi...</h2>
        </div>
      </div>
    );
  }

  const handleTestToast = async () => {
    setToastMsg(null);
    const res = await onTestNotification();
    if (res.ok) {
      setToastMsg({
        kind: 'ok',
        text: 'Đã gửi thông báo mẫu tới góc dưới phải Windows! (Nếu không thấy, kiểm tra đã tắt chế độ Do Not Disturb / Focus Assist trên Windows chưa.)',
      });
    } else {
      setToastMsg({
        kind: 'error',
        text: res.error ?? 'Không thể gửi thông báo Windows.',
      });
    }
  };

  return (
    <div className="page-container">
      <header className="page-header">
        <div>
          <h1 className="page-title">Lớp phủ nổi &amp; Thông báo Windows</h1>
          <p className="page-description">
            Chọn cách nhận đáp án AI: hiện trên Lớp phủ nổi ở góc màn hình, gửi qua Thông báo
            Windows kiểu Zalo, hoặc bật cả hai cùng lúc.
          </p>
        </div>
        <div className="btn-group">
          <button type="button" className="btn" onClick={() => void onToggleOverlay()}>
            Ẩn / Hiện (F10)
          </button>
          <button type="button" className="btn btn-primary" onClick={() => void onShowDemo()}>
            Xem thử Lớp phủ (Demo)
          </button>
        </div>
      </header>

      {/* Output Channels: Windows Native Toast (Zalo-style) & Floating Overlay */}
      <section className="card">
        <div className="card-title-row">
          <h2 className="card-title">Kênh gửi kết quả (Thông báo Windows kiểu Zalo &amp; Lớp phủ)</h2>
          <button type="button" className="btn btn-sm" onClick={() => void handleTestToast()}>
            Gửi thử thông báo Windows
          </button>
        </div>

        {toastMsg && (
          <div
            className={`alert-banner ${toastMsg.kind === 'error' ? 'alert-error' : 'alert-ok'}`}
            role="status"
          >
            <span>{toastMsg.text}</span>
            <button type="button" className="btn-link" onClick={() => setToastMsg(null)}>
              Đóng
            </button>
          </div>
        )}

        <div className="binding-list">
          <div className="binding-row">
            <div>
              <div className="binding-action">Gửi kết quả qua Thông báo Windows (kiểu Zalo)</div>
              <div className="stat-subtext">
                Đáp án tự hiện lên ở góc dưới bên phải màn hình và lưu lại trong Trung tâm thông
                báo Windows (Notification Center) giống tin nhắn Zalo — nhấn vào thông báo để xem
                lại chi tiết.
              </div>
            </div>
            <label className="switch-label">
              <input
                type="checkbox"
                checked={settings.windowsNotificationEnabled}
                onChange={(e) =>
                  void onUpdateSettings({ windowsNotificationEnabled: e.target.checked })
                }
              />
              <span>{settings.windowsNotificationEnabled ? 'Đang bật' : 'Đã tắt'}</span>
            </label>
          </div>

          {settings.windowsNotificationEnabled && (
            <div className="binding-row">
              <div>
                <div className="binding-action">Tắt âm thanh thông báo (Im lặng)</div>
                <div className="stat-subtext">
                  Bật để thông báo Windows trượt lên êm ái không phát tiếng chuông hệ thống.
                </div>
              </div>
              <label className="switch-label">
                <input
                  type="checkbox"
                  checked={settings.windowsNotificationSilent}
                  onChange={(e) =>
                    void onUpdateSettings({ windowsNotificationSilent: e.target.checked })
                  }
                />
                <span>{settings.windowsNotificationSilent ? 'Im lặng' : 'Có chuông'}</span>
              </label>
            </div>
          )}

          <div className="binding-row">
            <div>
              <div className="binding-action">Hiển thị Lớp phủ nổi (Floating Overlay)</div>
              <div className="stat-subtext">
                Nếu bạn chỉ muốn nhận đáp án qua Thông báo Windows kiểu Zalo và không cần khung nổi
                trên màn hình, hãy tắt mục này.
              </div>
            </div>
            <label className="switch-label">
              <input
                type="checkbox"
                checked={settings.showOverlay}
                onChange={(e) => void onUpdateSettings({ showOverlay: e.target.checked })}
              />
              <span>{settings.showOverlay ? 'Đang bật' : 'Đã tắt'}</span>
            </label>
          </div>
        </div>
      </section>

      {/* Minimal & Silent Background Mode */}
      <section className="card">
        <h2 className="card-title">Chế độ Siêu Gọn &amp; Chạy ngầm im lặng</h2>
        <div className="binding-list">
          <div className="binding-row">
            <div>
              <div className="binding-action">Chế độ Siêu Gọn (Chỉ hiện chữ đáp án ở góc màn hình)</div>
              <div className="stat-subtext">
                Bỏ khung tiêu đề, bỏ câu hỏi lặp lại và bỏ thanh trạng thái — chỉ hiện đúng đáp án
                nhỏ gọn ở góc phải màn hình.
              </div>
            </div>
            <label className="switch-label">
              <input
                type="checkbox"
                checked={settings.minimalMode}
                onChange={(e) => void onUpdateSettings({ minimalMode: e.target.checked })}
              />
              <span>{settings.minimalMode ? 'Siêu gọn' : 'Đầy đủ'}</span>
            </label>
          </div>

          <div className="binding-row">
            <div>
              <div className="binding-action">Chạy nền im lặng khi đang tìm đáp án</div>
              <div className="stat-subtext">
                Không bật khung "Đang tải..." lúc chờ AI; chỉ hiện đáp án ở góc màn hình ngay khi
                tìm xong.
              </div>
            </div>
            <label className="switch-label">
              <input
                type="checkbox"
                checked={settings.hideWhileLoading}
                onChange={(e) => void onUpdateSettings({ hideWhileLoading: e.target.checked })}
              />
              <span>{settings.hideWhileLoading ? 'Im lặng' : 'Hiện đang tải'}</span>
            </label>
          </div>
          <div className="binding-row">
            <div>
              <div className="binding-action">Bấm chuột phải để tắt nhanh khi đáp án đang hiện</div>
              <div className="stat-subtext">
                Nhấn chuột phải (trên khung đáp án hoặc bất kỳ đâu) để ẩn ngay đáp án; khi đáp án
                đã tắt, chuột phải hoạt động hoàn toàn bình thường. *(Muốn chuột phải vừa ẩn vừa
                hiện mọi lúc, có thể gán Chuột phải cho "Ẩn / Hiện lớp phủ" ở mục Phím tắt &amp;
                Chuột.)*
              </div>
            </div>
            <label className="switch-label">
              <input
                type="checkbox"
                checked={settings.dismissOnRightClick}
                onChange={(e) =>
                  void onUpdateSettings({ dismissOnRightClick: e.target.checked })
                }
              />
              <span>{settings.dismissOnRightClick ? 'Đang bật' : 'Đã tắt'}</span>
            </label>
          </div>
        </div>
      </section>

      {/* Position & Size */}
      <section className="card">
        <div className="card-title-row">
          <div>
            <h2 className="card-title">Vị trí &amp; Kích thước</h2>
            <p className="page-description">
              Bạn có thể kéo thanh tiêu đề của lớp phủ để di chuyển hoặc kéo viền để đổi kích thước
              — ứng dụng tự động lưu lại.
            </p>
          </div>
          <button type="button" className="btn btn-sm" onClick={() => void onResetSettings()}>
            Đặt lại mặc định
          </button>
        </div>

        <div className="settings-grid">
          <label className="field-group">
            <span className="field-label">Vị trí hiển thị</span>
            <select
              className="select-input"
              value={settings.position}
              onChange={(e) =>
                void onUpdateSettings({ position: e.target.value as OverlayPositionPreset })
              }
            >
              {POSITION_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
            {settings.position === 'custom' &&
              settings.customX !== null &&
              settings.customY !== null && (
                <span className="stat-subtext">
                  Tọa độ đã lưu: X = {settings.customX}, Y = {settings.customY}
                </span>
              )}
          </label>

          <label className="field-group">
            <span className="field-label">
              Độ mờ / Độ rõ (Opacity): <strong>{Math.round(settings.opacity * 100)}%</strong>
            </span>
            <input
              type="range"
              min={15}
              max={100}
              step={2}
              value={Math.round(settings.opacity * 100)}
              onChange={(e) =>
                void onUpdateSettings({ opacity: Number.parseInt(e.target.value, 10) / 100 })
              }
            />
            <span className="stat-subtext">
              Kéo xuống thấp (25%–65%) để khung đáp án thật mờ, trong suốt và khó nhận ra ở góc màn
              hình.
            </span>
          </label>

          <label className="field-group">
            <span className="field-label">
              Chiều rộng: <strong>{settings.width} px</strong>
            </span>
            <input
              type="range"
              min={180}
              max={640}
              step={10}
              value={settings.width}
              onChange={(e) =>
                void onUpdateSettings({ width: Number.parseInt(e.target.value, 10) })
              }
            />
          </label>

          <label className="field-group">
            <span className="field-label">
              Chiều cao: <strong>{settings.height} px</strong>
            </span>
            <input
              type="range"
              min={56}
              max={640}
              step={8}
              value={settings.height}
              onChange={(e) =>
                void onUpdateSettings({ height: Number.parseInt(e.target.value, 10) })
              }
            />
          </label>
        </div>
      </section>

      {/* Auto Dismiss & Display Content */}
      <section className="card">
        <h2 className="card-title">Tự động đóng &amp; Nội dung hiển thị</h2>

        <div className="binding-list">
          <div className="binding-row">
            <div>
              <div className="binding-action">Tự động đóng sau khi hiển thị kết quả</div>
              <div className="stat-subtext">
                Chỉ bắt đầu đếm ngược sau khi AI trả về kết quả thành công (không tính thời gian chờ
                API). Bấm <code>F9</code> / <code>M3</code> để đóng ngay, hoặc bấm <strong>Ghim</strong>{' '}
                trên lớp phủ để giữ lại.
              </div>
            </div>
            <label className="switch-label">
              <input
                type="checkbox"
                checked={settings.autoDismissEnabled}
                onChange={(e) =>
                  void onUpdateSettings({ autoDismissEnabled: e.target.checked })
                }
              />
              <span>{settings.autoDismissEnabled ? 'Đang bật' : 'Đã tắt'}</span>
            </label>
          </div>

          <div className="binding-row">
            <div style={{ flex: 1 }}>
              <div className="binding-action">
                Thời gian hiển thị trước khi tự đóng:{' '}
                <strong>{settings.autoDismissSeconds} giây</strong>
              </div>
              <div className="stat-subtext">Mặc định: 5 giây (tuỳ chỉnh từ 2 đến 30 giây).</div>
            </div>
            <input
              type="range"
              min={2}
              max={30}
              step={1}
              style={{ width: 180 }}
              disabled={!settings.autoDismissEnabled}
              value={settings.autoDismissSeconds}
              onChange={(e) =>
                void onUpdateSettings({
                  autoDismissSeconds: Number.parseInt(e.target.value, 10),
                })
              }
            />
          </div>

          <div className="binding-row">
            <div>
              <div className="binding-action">Hiển thị phần Giải thích (Explanation)</div>
              <div className="stat-subtext">
                Tắt nếu bạn chỉ muốn lớp phủ cực gọn chỉ hiện Câu hỏi và Đáp án.
              </div>
            </div>
            <label className="switch-label">
              <input
                type="checkbox"
                checked={settings.showExplanation}
                onChange={(e) => void onUpdateSettings({ showExplanation: e.target.checked })}
              />
              <span>{settings.showExplanation ? 'Đang hiện' : 'Đang ẩn'}</span>
            </label>
          </div>

          <div className="binding-row">
            <div>
              <div className="binding-action">Hiển thị Độ tin cậy ước lượng (Confidence)</div>
              <div className="stat-subtext">
                Hiển thị điểm ước lượng của AI (0.00 – 1.00) ở góc trên lớp phủ.
              </div>
            </div>
            <label className="switch-label">
              <input
                type="checkbox"
                checked={settings.showConfidence}
                onChange={(e) => void onUpdateSettings({ showConfidence: e.target.checked })}
              />
              <span>{settings.showConfidence ? 'Đang hiện' : 'Đang ẩn'}</span>
            </label>
          </div>
        </div>
      </section>
    </div>
  );
};
