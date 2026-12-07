import React from 'react';
import type { AppInfo, GeneralSettings, ThemeMode, UiScale } from '../../shared/types/app';
import type { UpdateStatusPayload } from '../../shared/types/update';

interface AboutPageProps {
  appInfo: AppInfo;
  theme: ThemeMode;
  generalSettings: GeneralSettings | null;
  updateStatus: UpdateStatusPayload | null;
  onChangeTheme: (theme: ThemeMode) => void;
  onUpdateGeneralSettings: (patch: Partial<GeneralSettings>) => Promise<GeneralSettings>;
  onOpenWelcomeWizard: () => void;
  onOpenDataDir: () => Promise<void>;
  onQuitCompletely: () => Promise<void>;
  onCheckUpdates: () => Promise<UpdateStatusPayload | null>;
  onDownloadAndInstallUpdate: () => Promise<UpdateStatusPayload | null>;
  onCancelUpdateDownload: () => Promise<void>;
  onOpenReleasePage: () => Promise<void>;
}

function formatMegabytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return '0 MB';
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

const SCALE_OPTIONS: { value: UiScale; label: string }[] = [
  { value: 90, label: '90% (Gọn)' },
  { value: 100, label: '100% (Mặc định)' },
  { value: 110, label: '110% (Lớn)' },
  { value: 125, label: '125% (Rất lớn)' },
];

export const AboutPage: React.FC<AboutPageProps> = ({
  appInfo,
  theme,
  generalSettings,
  updateStatus,
  onChangeTheme,
  onUpdateGeneralSettings,
  onOpenWelcomeWizard,
  onOpenDataDir,
  onQuitCompletely,
  onCheckUpdates,
  onDownloadAndInstallUpdate,
  onCancelUpdateDownload,
  onOpenReleasePage,
}) => {
  const uiScale = generalSettings?.uiScale ?? 100;
  const minimizeToTray = generalSettings?.minimizeToTrayOnClose ?? true;
  const isCheckingUpdate = updateStatus?.phase === 'checking';
  const isDownloadingUpdate = updateStatus?.phase === 'downloading';
  const hasUpdate =
    updateStatus?.phase === 'available' ||
    updateStatus?.phase === 'downloading' ||
    updateStatus?.phase === 'ready';
  const downloadPercent = updateStatus?.downloadPercent ?? 0;

  return (
    <div className="page-container">
      <header className="page-header">
        <div>
          <h1 className="page-title">Giao diện, Hệ thống &amp; Giới thiệu</h1>
          <p className="page-description">
            Tuỳ chỉnh giao diện Sáng/Tối, tỷ lệ hiển thị, chạy nền System Tray và thông tin bảo mật.
          </p>
        </div>
        <div className="btn-group">
          <button type="button" className="btn btn-sm" onClick={onOpenWelcomeWizard}>
            Mở hướng dẫn lần đầu
          </button>
          <button type="button" className="btn btn-sm" onClick={() => void onQuitCompletely()}>
            Thoát hoàn toàn
          </button>
        </div>
      </header>

      {/* Software Auto-Update */}
      <section className="card">
        <div className="card-title-row">
          <div>
            <h2 className="card-title">Cập nhật phần mềm (GitHub Releases)</h2>
            <div className="stat-subtext">
              Phiên bản hiện tại: <strong>v{appInfo.version}</strong> · Tự động kiểm tra ngầm mỗi
              lần mở ứng dụng.
            </div>
          </div>
          <div className="btn-group">
            <button
              type="button"
              className="btn btn-sm"
              disabled={isCheckingUpdate || isDownloadingUpdate}
              onClick={() => void onCheckUpdates()}
            >
              {isCheckingUpdate ? 'Đang kiểm tra...' : 'Kiểm tra bản cập nhật'}
            </button>
            <button type="button" className="btn btn-sm" onClick={() => void onOpenReleasePage()}>
              Trang Releases
            </button>
          </div>
        </div>

        {updateStatus?.phase === 'up_to_date' && (
          <div className="alert-banner alert-ok">
            <span>
              Bạn đang dùng phiên bản mới nhất (<strong>v{updateStatus.currentVersion}</strong>).
            </span>
          </div>
        )}

        {updateStatus?.phase === 'error' && (
          <div className="alert-banner alert-error">
            <span>{updateStatus.error ?? 'Không thể kiểm tra bản cập nhật.'}</span>
          </div>
        )}

        {hasUpdate && updateStatus && (
          <div className="update-card-detail">
            <div className="update-banner-top">
              <div className="update-banner-heading">
                <span className="badge accent">Có bản mới</span>
                <strong>
                  {updateStatus.releaseTitle || `Screen AI Tester v${updateStatus.latestVersion}`}
                </strong>
                <span className="stat-subtext">
                  v{updateStatus.currentVersion} → <strong>v{updateStatus.latestVersion}</strong>
                  {updateStatus.assetSizeBytes
                    ? ` · ${formatMegabytes(updateStatus.assetSizeBytes)}`
                    : ''}
                </span>
              </div>

              <div className="btn-group">
                {updateStatus.phase === 'available' && (
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    onClick={() => void onDownloadAndInstallUpdate()}
                  >
                    {updateStatus.isPortableMode ? 'Tải bản Portable mới' : 'Cập nhật ngay'}
                  </button>
                )}

                {updateStatus.phase === 'downloading' && (
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => void onCancelUpdateDownload()}
                  >
                    Huỷ tải
                  </button>
                )}

                {updateStatus.phase === 'ready' && (
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    onClick={() => void onDownloadAndInstallUpdate()}
                  >
                    {updateStatus.isPortableMode ? 'Mở tệp Portable ZIP' : 'Chạy bộ cài ngay'}
                  </button>
                )}
              </div>
            </div>

            {updateStatus.releaseNotes && (
              <div className="update-notes">
                <div className="update-notes-label">Có gì mới trong phiên bản này:</div>
                <div className="update-notes-body">{updateStatus.releaseNotes}</div>
              </div>
            )}

            {isDownloadingUpdate && (
              <div className="update-progress-wrap">
                <div className="update-progress-meta">
                  <span>Đang tải {updateStatus.assetName ?? 'bản cập nhật'}...</span>
                  <span>
                    <strong>{downloadPercent}%</strong>
                    {updateStatus.totalBytes
                      ? ` (${formatMegabytes(updateStatus.downloadedBytes)} / ${formatMegabytes(updateStatus.totalBytes)})`
                      : ''}
                  </span>
                </div>
                <div
                  className="update-progress-track"
                  role="progressbar"
                  aria-valuenow={downloadPercent}
                  aria-valuemin={0}
                  aria-valuemax={100}
                >
                  <div className="update-progress-fill" style={{ width: `${downloadPercent}%` }} />
                </div>
              </div>
            )}

            {updateStatus.phase === 'ready' && (
              <div className="stat-subtext">
                {updateStatus.isPortableMode
                  ? 'Tệp ZIP đã được lưu vào thư mục Downloads. Hãy giải nén đè vào thư mục ứng dụng (giữ nguyên thư mục data/ để không mất cài đặt).'
                  : 'Bộ cài đã tải xong và được khởi chạy. Ứng dụng sẽ tự thoát để bộ cài nâng cấp phiên bản mới.'}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Appearance & UI Scale */}
      <section className="card">
        <h2 className="card-title">Giao diện &amp; Tỷ lệ hiển thị (Appearance)</h2>

        <div className="binding-list">
          <div className="binding-row">
            <div>
              <div className="binding-action">Chế độ màu (Light / Dark Mode)</div>
              <div className="stat-subtext">
                Tự động đồng bộ cho cả Cửa sổ chính và Lớp phủ nổi (Floating Overlay).
              </div>
            </div>
            <div className="segmented-control" role="radiogroup" aria-label="Chế độ giao diện">
              <button
                type="button"
                role="radio"
                aria-checked={theme === 'dark'}
                className={`segmented-btn${theme === 'dark' ? ' active' : ''}`}
                onClick={() => onChangeTheme('dark')}
              >
                Tối
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={theme === 'light'}
                className={`segmented-btn${theme === 'light' ? ' active' : ''}`}
                onClick={() => onChangeTheme('light')}
              >
                Sáng
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={theme === 'system'}
                className={`segmented-btn${theme === 'system' ? ' active' : ''}`}
                onClick={() => onChangeTheme('system')}
              >
                Hệ thống
              </button>
            </div>
          </div>

          <div className="binding-row">
            <div>
              <div className="binding-action">Tỷ lệ giao diện (UI Scale)</div>
              <div className="stat-subtext">
                Phóng to hoặc thu gọn cửa sổ quản lý nếu màn hình của bạn có độ phân giải cao.
              </div>
            </div>
            <div className="segmented-control" role="radiogroup" aria-label="Tỷ lệ giao diện">
              {SCALE_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  role="radio"
                  aria-checked={uiScale === opt.value}
                  className={`segmented-btn${uiScale === opt.value ? ' active' : ''}`}
                  onClick={() => void onUpdateGeneralSettings({ uiScale: opt.value })}
                >
                  {opt.value}%
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* System Tray & Background Operation */}
      <section className="card">
        <h2 className="card-title">Khay hệ thống (System Tray) &amp; Chạy nền</h2>
        <div className="binding-list">
          <div className="binding-row">
            <div>
              <div className="binding-action">Thu nhỏ vào khay hệ thống khi bấm nút đóng (X)</div>
              <div className="stat-subtext">
                Giữ phím tắt (F8 / Shift+F8) và nút chuột (M4 / M5) hoạt động liên tục ở nền. Để
                thoát hẳn ứng dụng, chuột phải vào biểu tượng khay hệ thống →{' '}
                <strong>Thoát hoàn toàn</strong>.
              </div>
            </div>
            <label className="switch-label">
              <input
                type="checkbox"
                checked={minimizeToTray}
                onChange={(e) =>
                  void onUpdateGeneralSettings({ minimizeToTrayOnClose: e.target.checked })
                }
              />
              <span>{minimizeToTray ? 'Đang bật' : 'Đã tắt'}</span>
            </label>
          </div>
        </div>
      </section>

      {/* App & Storage Info */}
      <section className="card">
        <div className="card-title-row">
          <h2 className="card-title">Thông số kỹ thuật &amp; Lưu trữ</h2>
          <button type="button" className="btn btn-sm" onClick={() => void onOpenDataDir()}>
            Mở thư mục cấu hình
          </button>
        </div>
        <div className="info-list">
          <div className="info-row">
            <span className="info-key">Tên &amp; Phiên bản</span>
            <span className="info-val">
              {appInfo.name} v{appInfo.version}
            </span>
          </div>
          <div className="info-row">
            <span className="info-key">Chế độ lưu dữ liệu</span>
            <span className="info-val">
              {appInfo.isPortableMode ? 'Portable Mode (./data)' : 'Standard Windows UserData'}
            </span>
          </div>
          <div className="info-row">
            <span className="info-key">Thư mục lưu cài đặt</span>
            <span className="info-val">
              <code>{appInfo.dataDir}</code>
            </span>
          </div>
          <div className="info-row">
            <span className="info-key">Electron / Chromium / Node.js</span>
            <span className="info-val">
              {appInfo.electronVersion} / {appInfo.chromeVersion} / {appInfo.nodeVersion}
            </span>
          </div>
          <div className="info-row">
            <span className="info-key">Bảo mật tiến trình</span>
            <span className="info-val">
              Context Isolation: Bật · Node Integration: Tắt · Sandbox: Bật · DPAPI: Bật
            </span>
          </div>
        </div>
      </section>

      {/* Privacy & Security Disclosure */}
      <section className="card">
        <h2 className="card-title">Quyền riêng tư &amp; Giới hạn bảo mật cục bộ</h2>
        <p className="page-description">
          • Ảnh chụp màn hình chỉ được gửi trực tiếp từ máy bạn tới Google Gemini hoặc Anthropic
          Claude API để phân tích câu hỏi, không qua máy chủ trung gian và không tự lưu ra ổ cứng
          mặc định.
          <br />• API Key được mã hoá bằng <strong>Windows DPAPI (Electron safeStorage)</strong> gắn
          chặt với tài khoản Windows hiện tại. Cơ chế này ngăn đọc trộm file từ người dùng khác hoặc
          máy khác (khi chuyển bản Portable sang máy B, bạn cần nhập lại API Key), nhưng không thể
          chống lại phần mềm độc hại đã chạy dưới cùng quyền tài khoản Windows của bạn.
        </p>
      </section>
    </div>
  );
};
