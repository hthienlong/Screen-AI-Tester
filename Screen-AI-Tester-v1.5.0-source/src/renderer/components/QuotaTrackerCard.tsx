import React, { useEffect, useState } from 'react';
import type { ModelQuotaEntry, QuotaSnapshot } from '../../shared/types/ai';

interface QuotaTrackerCardProps {
  quota: QuotaSnapshot | null;
  onUpdateModel: (
    modelId: string,
    patch: { usedToday?: number; dailyLimit?: number; clearLock?: boolean }
  ) => Promise<QuotaSnapshot>;
  onResetAll: () => Promise<QuotaSnapshot>;
}

function formatCountdown(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hrs > 0) return `${hrs}g ${mins}p ${secs}s`;
  if (mins > 0) return `${mins}p ${secs}s`;
  return `${secs}s`;
}

function formatLocalResetClock(epochMs: number): string {
  const dt = new Date(epochMs);
  return dt.toLocaleString('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
    day: '2-digit',
    month: '2-digit',
    hour12: false,
  });
}

export const QuotaTrackerCard: React.FC<QuotaTrackerCardProps> = ({
  quota,
  onUpdateModel,
  onResetAll,
}) => {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [editingModelId, setEditingModelId] = useState<string | null>(null);
  const [editUsed, setEditUsed] = useState('0');
  const [editLimit, setEditLimit] = useState('20');

  useEffect(() => {
    const timer = setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  if (!quota) {
    return null;
  }

  const msUntilReset = Math.max(0, quota.nextResetAtMs - nowMs);
  const localResetLabel = formatLocalResetClock(quota.nextResetAtMs);

  const startEdit = (item: ModelQuotaEntry) => {
    setEditingModelId(item.modelId);
    setEditUsed(String(item.usedToday));
    setEditLimit(String(item.dailyLimit));
  };

  const saveEdit = async (modelId: string) => {
    const used = Number.parseInt(editUsed, 10);
    const limit = Number.parseInt(editLimit, 10);
    await onUpdateModel(modelId, {
      usedToday: Number.isFinite(used) ? Math.max(0, used) : 0,
      dailyLimit: Number.isFinite(limit) ? Math.max(1, limit) : 20,
    });
    setEditingModelId(null);
  };

  return (
    <section className="card">
      <div className="card-title-row">
        <div>
          <h2 className="card-title">Bộ đếm Quota Gemini hôm nay (Local Quota Tracker)</h2>
          <p className="stat-subtext" style={{ marginTop: 2 }}>
            Reset tự động lúc <strong>{localResetLabel}</strong> (còn{' '}
            <strong>{formatCountdown(msUntilReset)}</strong> · mốc 00:00{' '}
            <code>America/Los_Angeles</code>)
          </p>
        </div>
        <button type="button" className="btn btn-sm" onClick={() => void onResetAll()}>
          Đặt lại tất cả
        </button>
      </div>

      <div className="quota-routing-summary">
        <div>
          <strong>Chế độ Nhanh:</strong> <code>3.5-flash-lite</code> → <code>3.1-flash-lite</code>
        </div>
        <div>
          <strong>Chế độ Sâu:</strong> <code>3.8-flash</code> → <code>3.7-flash</code> →{' '}
          <code>3.6-flash</code> → <code>3.5-flash-lite</code> → <code>3.1-flash-lite</code>{' '}
          <span className="stat-subtext">(đã loại 3.5-flash dùng chung lượt với 3.6-flash)</span>
        </div>
      </div>

      <div className="quota-list">
        {quota.models.map((item) => {
          const pct = Math.min(100, Math.round((item.usedToday / Math.max(1, item.dailyLimit)) * 100));
          const isEditing = editingModelId === item.modelId;

          const cooldownLeftSec =
            item.state === 'cooldown' && item.cooldownUntilMs
              ? Math.max(0, Math.ceil((item.cooldownUntilMs - nowMs) / 1000))
              : 0;
          const effectiveState =
            item.state === 'cooldown' && cooldownLeftSec <= 0 ? 'ready' : item.state;

          const statusMeta =
            effectiveState === 'exhausted'
              ? { label: 'Hết lượt', dot: 'danger' }
              : effectiveState === 'cooldown'
              ? { label: `Tạm nghỉ (${cooldownLeftSec}s)`, dot: 'warning' }
              : { label: 'Sẵn sàng', dot: 'success' };

          return (
            <div key={item.modelId} className="quota-row">
              <div className="quota-row-top">
                <div className="quota-model-info">
                  <span className={`badge${item.tier === 'deep' ? ' accent' : ''}`}>
                    {item.tier === 'deep' ? 'Sâu' : 'Nhanh'}
                  </span>
                  <strong>{item.modelId}</strong>
                  <span className="badge">
                    <span className={`status-dot ${statusMeta.dot}`} aria-hidden="true" />
                    {statusMeta.label}
                  </span>
                </div>

                <div className="btn-group">
                  <span className="quota-count">
                    <strong>{item.usedToday}</strong> / {item.dailyLimit}
                  </span>

                  {!isEditing && (
                    <>
                      <button
                        type="button"
                        className="btn-inline"
                        title="Giảm 1 lượt"
                        disabled={item.usedToday <= 0}
                        onClick={() =>
                          void onUpdateModel(item.modelId, {
                            usedToday: Math.max(0, item.usedToday - 1),
                          })
                        }
                      >
                        -1
                      </button>
                      <button
                        type="button"
                        className="btn-inline"
                        title="Tăng 1 lượt"
                        onClick={() =>
                          void onUpdateModel(item.modelId, {
                            usedToday: item.usedToday + 1,
                          })
                        }
                      >
                        +1
                      </button>
                      {effectiveState !== 'ready' && (
                        <button
                          type="button"
                          className="btn-inline"
                          title="Mở khoá tạm nghỉ / hết lượt thủ công"
                          onClick={() =>
                            void onUpdateModel(item.modelId, { clearLock: true })
                          }
                        >
                          Mở khoá
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn-inline"
                        onClick={() => startEdit(item)}
                      >
                        Sửa
                      </button>
                    </>
                  )}
                </div>
              </div>

              <div className="quota-bar-track">
                <div
                  className={`quota-bar-fill ${
                    effectiveState === 'exhausted'
                      ? 'danger'
                      : effectiveState === 'cooldown'
                      ? 'warning'
                      : ''
                  }`}
                  style={{ width: `${pct}%` }}
                />
              </div>

              {effectiveState === 'cooldown' && item.cooldownReason && (
                <div className="stat-subtext">{item.cooldownReason}</div>
              )}

              {isEditing && (
                <div className="quota-edit-row">
                  <label className="quota-edit-field">
                    <span>Đã dùng:</span>
                    <input
                      type="number"
                      min={0}
                      max={100000}
                      className="text-input quota-num-input"
                      value={editUsed}
                      onChange={(e) => setEditUsed(e.target.value)}
                    />
                  </label>
                  <label className="quota-edit-field">
                    <span>Trần ngày:</span>
                    <input
                      type="number"
                      min={1}
                      max={100000}
                      className="text-input quota-num-input"
                      value={editLimit}
                      onChange={(e) => setEditLimit(e.target.value)}
                    />
                  </label>
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    onClick={() => void saveEdit(item.modelId)}
                  >
                    Lưu
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => setEditingModelId(null)}
                  >
                    Huỷ
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
};
