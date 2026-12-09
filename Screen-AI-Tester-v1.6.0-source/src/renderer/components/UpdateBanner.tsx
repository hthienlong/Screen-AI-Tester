import React, { useState } from 'react';
import type { UpdateStatusPayload } from '../../shared/types/update';

interface UpdateBannerProps {
  status: UpdateStatusPayload | null;
  dismissed: boolean;
  onDismiss: () => void;
  onDownloadAndInstall: () => Promise<UpdateStatusPayload | null>;
  onCancelDownload: () => Promise<void>;
  onOpenReleasePage: () => Promise<void>;
}

function formatMegabytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return '0 MB';
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const UpdateBanner: React.FC<UpdateBannerProps> = ({
  status,
  dismissed,
  onDismiss,
  onDownloadAndInstall,
  onCancelDownload,
  onOpenReleasePage,
}) => {
  const [notesExpanded, setNotesExpanded] = useState(true);

  if (!status) return null;
  const visiblePhases = new Set(['available', 'downloading', 'ready']);
  if (!visiblePhases.has(status.phase)) return null;
  if (status.phase === 'available' && dismissed) return null;

  const isDownloading = status.phase === 'downloading';
  const isReady = status.phase === 'ready';
  const percent = status.downloadPercent ?? 0;

  return (
    <section className="update-banner" role="region" aria-label="Thông báo cập nhật phần mềm">
      <div className="update-banner-top">
        <div className="update-banner-heading">
          <span className="badge accent">Phiên bản mới</span>
          <strong className="update-banner-title">
            {status.releaseTitle || `Screen AI Tester v${status.latestVersion}`}
          </strong>
          <span className="stat-subtext">
            v{status.currentVersion} → <strong>v{status.latestVersion}</strong>
            {status.assetSizeBytes ? ` · ${formatMegabytes(status.assetSizeBytes)}` : ''}
          </span>
        </div>

        <div className="btn-group">
          {!isDownloading && !isReady && (
            <>
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={() => void onDownloadAndInstall()}
              >
                {status.isPortableMode ? 'Tải bản Portable mới' : 'Cập nhật ngay'}
              </button>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setNotesExpanded((prev) => !prev)}
              >
                {notesExpanded ? 'Ẩn chi tiết' : 'Xem thay đổi'}
              </button>
              <button type="button" className="btn btn-sm" onClick={onDismiss}>
                Để sau
              </button>
            </>
          )}

          {isDownloading && (
            <button type="button" className="btn btn-sm" onClick={() => void onCancelDownload()}>
              Huỷ tải
            </button>
          )}

          {isReady && (
            <>
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={() => void onDownloadAndInstall()}
              >
                {status.isPortableMode ? 'Mở thư mục tệp ZIP' : 'Chạy bộ cài ngay'}
              </button>
              <button type="button" className="btn btn-sm" onClick={() => void onOpenReleasePage()}>
                Xem trên GitHub
              </button>
            </>
          )}
        </div>
      </div>

      {status.releaseNotes && notesExpanded && !isDownloading && (
        <div className="update-notes">
          <div className="update-notes-label">Nội dung thay đổi (Release Notes):</div>
          <div className="update-notes-body">{status.releaseNotes}</div>
        </div>
      )}

      {isDownloading && (
        <div className="update-progress-wrap">
          <div className="update-progress-meta">
            <span>
              Đang tải bản cập nhật ({status.assetName ?? `v${status.latestVersion}`})...
            </span>
            <span>
              <strong>{percent}%</strong>
              {status.totalBytes
                ? ` (${formatMegabytes(status.downloadedBytes)} / ${formatMegabytes(status.totalBytes)})`
                : ''}
            </span>
          </div>
          <div className="update-progress-track" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
            <div className="update-progress-fill" style={{ width: `${percent}%` }} />
          </div>
        </div>
      )}

      {isReady && (
        <div className="stat-subtext">
          {status.isPortableMode
            ? 'Đã tải xong bản Portable ZIP vào thư mục Downloads và mở File Explorer. Hãy giải nén đè vào thư mục ứng dụng (giữ nguyên thư mục data/).'
            : 'Đã tải xong bộ cài mới và đang mở trình cài đặt. Ứng dụng hiện tại sẽ tự đóng để cập nhật sạch sẽ.'}
        </div>
      )}
    </section>
  );
};
