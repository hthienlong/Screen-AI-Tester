import React from 'react';
import type { DisplayInfo } from '../../shared/types/app';
import type {
  CaptureFailure,
  CaptureResult,
  ImageFormat,
  MaxResolutionPreset,
  ScreenshotSettings,
} from '../../shared/types/capture';

interface ScreenshotSettingsPageProps {
  settings: ScreenshotSettings | null;
  displays: DisplayInfo[];
  lastCapture: CaptureResult | null;
  lastError: CaptureFailure | null;
  capturing: boolean;
  onRefreshDisplays: () => Promise<void>;
  onUpdateSettings: (patch: Partial<ScreenshotSettings>) => Promise<void>;
  onCaptureFullscreen: () => Promise<void>;
  onCaptureRegion: () => Promise<void>;
  onClearPreview: () => Promise<void>;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}

export const ScreenshotSettingsPage: React.FC<ScreenshotSettingsPageProps> = ({
  settings,
  displays,
  lastCapture,
  lastError,
  capturing,
  onRefreshDisplays,
  onUpdateSettings,
  onCaptureFullscreen,
  onCaptureRegion,
  onClearPreview,
}) => {
  if (!settings) {
    return (
      <div className="page-container">
        <div className="card">
          <h2 className="card-title">Đang tải cài đặt chụp màn hình...</h2>
        </div>
      </div>
    );
  }

  return (
    <div className="page-container">
      <header className="page-header">
        <div>
          <h1 className="page-title">Cài đặt Chụp màn hình</h1>
          <p className="page-description">
            Hỗ trợ đa màn hình, tự động tính Windows DPI Scaling và ẩn hoàn toàn lớp phủ trước khi
            chụp.
          </p>
        </div>
        <div className="btn-group">
          <button
            type="button"
            className="btn"
            disabled={capturing}
            onClick={() => void onCaptureFullscreen()}
          >
            Chụp toàn màn hình
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={capturing}
            onClick={() => void onCaptureRegion()}
          >
            Chụp vùng chọn
          </button>
        </div>
      </header>

      {lastError && (
        <div
          className={`alert-banner ${lastError.cancelled ? 'alert-neutral' : 'alert-error'}`}
          role="status"
        >
          <span>{lastError.error}</span>
          <button type="button" className="btn-link" onClick={() => void onClearPreview()}>
            Đóng
          </button>
        </div>
      )}

      {/* Settings Form */}
      <section className="card">
        <div className="card-title-row">
          <div>
            <h2 className="card-title">Cấu hình nguồn chụp &amp; chất lượng ảnh</h2>
            <p className="page-description">
              Áp dụng cho cả phím tắt (`F8` / `Shift+F8`) và nút chuột (`M4` / `M5`).
            </p>
          </div>
          <button type="button" className="btn btn-sm" onClick={() => void onRefreshDisplays()}>
            Làm mới màn hình
          </button>
        </div>

        <div className="settings-grid">
          <label className="field-group">
            <span className="field-label">Màn hình mục tiêu (Full Screen)</span>
            <select
              className="select-input"
              value={settings.monitorSelection}
              onChange={(e) => void onUpdateSettings({ monitorSelection: e.target.value })}
            >
              <option value="cursor">Màn hình đang đặt con trỏ chuột (Mặc định)</option>
              <option value="primary">Màn hình chính (Primary)</option>
              {displays.map((d) => (
                <option key={d.id} value={String(d.id)}>
                  {d.label} — {Math.round(d.width * d.scaleFactor)}×
                  {Math.round(d.height * d.scaleFactor)} px (Scale{' '}
                  {Math.round(d.scaleFactor * 100)}%)
                </option>
              ))}
            </select>
            <span className="stat-subtext">
              Với Chụp vùng chọn (Shift+F8 / M5), lớp phủ xuất hiện trên tất cả màn hình để bạn kéo
              chọn tự do.
            </span>
          </label>

          <label className="field-group">
            <span className="field-label">Độ phân giải tối đa (giữ tỷ lệ khung hình)</span>
            <select
              className="select-input"
              value={settings.maxResolution}
              onChange={(e) =>
                void onUpdateSettings({ maxResolution: e.target.value as MaxResolutionPreset })
              }
            >
              <option value="1920">Full HD — Tối đa 1920px (Cân bằng tốc độ &amp; độ nét)</option>
              <option value="2560">2K QHD — Tối đa 2560px (Chữ rất nhỏ / màn 4K)</option>
              <option value="original">Giữ nguyên độ phân giải gốc</option>
              <option value="1600">1600px (Gửi AI nhanh hơn khi mạng chậm)</option>
            </select>
            <span className="stat-subtext">
              Chỉ thu nhỏ nếu ảnh lớn hơn ngưỡng; ảnh vùng chọn nhỏ luôn giữ nguyên 100% độ nét.
            </span>
          </label>

          <label className="field-group">
            <span className="field-label">Định dạng ảnh gửi AI</span>
            <select
              className="select-input"
              value={settings.imageFormat}
              onChange={(e) =>
                void onUpdateSettings({ imageFormat: e.target.value as ImageFormat })
              }
            >
              <option value="jpeg">JPEG (Nhanh, dung lượng nhỏ — Khuyên dùng)</option>
              <option value="png">PNG (Không nén, sắc nét tuyệt đối cho code)</option>
            </select>
          </label>

          <label className="field-group">
            <span className="field-label">
              Chất lượng nén JPEG: <strong>{settings.imageQuality}%</strong>
            </span>
            <input
              type="range"
              min={70}
              max={100}
              step={5}
              disabled={settings.imageFormat === 'png'}
              value={settings.imageQuality}
              onChange={(e) =>
                void onUpdateSettings({ imageQuality: Number.parseInt(e.target.value, 10) })
              }
            />
            <span className="stat-subtext">
              {settings.imageFormat === 'png'
                ? 'PNG là định dạng không mất dữ liệu nên không dùng thanh chất lượng JPEG.'
                : 'Mức 85%–90% giúp chữ rõ nét mà dung lượng vẫn rất nhẹ.'}
            </span>
          </label>
        </div>
      </section>

      {/* Connected Displays Info */}
      <section className="card">
        <div className="card-title-row">
          <h2 className="card-title">Màn hình Windows đang kết nối</h2>
          <span className="badge">{displays.length} thiết bị</span>
        </div>
        <div className="binding-list">
          {displays.map((d) => (
            <div key={d.id} className="binding-row">
              <div>
                <div className="binding-action">
                  {d.label} {d.isPrimary ? '(Màn hình chính)' : ''}
                </div>
                <div className="stat-subtext">
                  DIP: {d.width}×{d.height} · Pixel vật lý: {Math.round(d.width * d.scaleFactor)}×
                  {Math.round(d.height * d.scaleFactor)} px · ID: {d.id}
                </div>
              </div>
              <span className="kbd-badge">Scaling {Math.round(d.scaleFactor * 100)}%</span>
            </div>
          ))}
        </div>
      </section>

      {/* RAM-only Live Capture Preview */}
      <section className="card">
        <div className="card-title-row">
          <div>
            <h2 className="card-title">Xem trước ảnh chụp gần nhất (Chỉ lưu tạm trong RAM)</h2>
            <p className="page-description">
              Thử bấm <code>F8</code> / <code>M4</code> (toàn màn hình) hoặc <code>Shift+F8</code> /{' '}
              <code>M5</code> (chọn vùng → <code>Enter</code>) từ bất kỳ ứng dụng nào để kiểm chứng
              độ chính xác. Ảnh không tự lưu ra ổ cứng.
            </p>
          </div>
          {lastCapture && (
            <button type="button" className="btn btn-sm" onClick={() => void onClearPreview()}>
              Xoá xem trước
            </button>
          )}
        </div>

        {lastCapture ? (
          <div className="preview-wrapper">
            <div className="preview-meta-grid">
              <div className="preview-meta-item">
                <span className="card-label">Chế độ</span>
                <strong>
                  {lastCapture.metadata.mode === 'fullscreen' ? 'Toàn màn hình' : 'Vùng chọn'}
                </strong>
              </div>
              <div className="preview-meta-item">
                <span className="card-label">Màn hình &amp; DPI</span>
                <strong>
                  {lastCapture.metadata.displayLabel} (
                  {Math.round(lastCapture.metadata.scaleFactor * 100)}%)
                </strong>
              </div>
              <div className="preview-meta-item">
                <span className="card-label">Kích thước ảnh</span>
                <strong>
                  {lastCapture.metadata.width} × {lastCapture.metadata.height} px
                </strong>
              </div>
              <div className="preview-meta-item">
                <span className="card-label">Dung lượng &amp; Thời gian</span>
                <strong>
                  {formatBytes(lastCapture.metadata.sizeBytes)} ·{' '}
                  {lastCapture.metadata.format.toUpperCase()} · {lastCapture.metadata.durationMs} ms
                </strong>
              </div>
            </div>

            <div className="preview-image-frame">
              <img
                src={lastCapture.dataUrl}
                alt="Ảnh chụp màn hình gần nhất"
                className="preview-image"
              />
            </div>
          </div>
        ) : (
          <div className="log-empty">
            Chưa có ảnh chụp nào trong phiên này. Hãy thử bấm <strong>F8 / M4</strong> hoặc{' '}
            <strong>Shift + F8 / M5</strong>!
          </div>
        )}
      </section>
    </div>
  );
};
