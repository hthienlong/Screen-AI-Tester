import React, { useCallback, useEffect, useState } from 'react';
import ReactDOM from 'react-dom/client';
import type { DipRect } from '../shared/types/capture';
import {
  MIN_SELECTION_DIP_SIZE,
  isValidSelectionRect,
  normalizeSelectionRect,
} from '../shared/utils/captureMath';

const params = new URLSearchParams(window.location.search);
const displayId = Number.parseInt(params.get('displayId') ?? '0', 10);
const scaleFactor = Number.parseFloat(params.get('scale') ?? '1') || 1;
const displayLabel = params.get('label') ?? 'Màn hình';

const SelectionOverlayApp: React.FC = () => {
  const [dragging, setDragging] = useState(false);
  const [origin, setOrigin] = useState<{ x: number; y: number } | null>(null);
  const [selection, setSelection] = useState<DipRect | null>(null);
  const [warning, setWarning] = useState<string | null>(null);

  useEffect(() => {
    if (!window.electronAPI) return;
    return window.electronAPI.onClearSelectionDraft((activeDisplayId) => {
      if (activeDisplayId !== displayId) {
        setDragging(false);
        setOrigin(null);
        setSelection(null);
        setWarning(null);
      }
    });
  }, []);

  const handleConfirm = useCallback(() => {
    if (!selection) {
      setWarning('Hãy kéo chuột trái để chọn vùng cần chụp trước khi nhấn Enter.');
      return;
    }
    if (!isValidSelectionRect(selection)) {
      setWarning(
        `Vùng chọn quá nhỏ (${Math.round(selection.width)}×${Math.round(
          selection.height
        )}). Tối thiểu ${MIN_SELECTION_DIP_SIZE}×${MIN_SELECTION_DIP_SIZE} px.`
      );
      return;
    }
    window.electronAPI?.confirmRegionSelection({
      displayId,
      rect: {
        x: Math.round(selection.x),
        y: Math.round(selection.y),
        width: Math.round(selection.width),
        height: Math.round(selection.height),
      },
    });
  }, [selection]);

  const handleCancel = useCallback(() => {
    window.electronAPI?.cancelRegionSelection();
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        handleCancel();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        handleConfirm();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [handleCancel, handleConfirm]);

  const onMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    setWarning(null);
    setDragging(true);
    setOrigin({ x: e.clientX, y: e.clientY });
    setSelection({ x: e.clientX, y: e.clientY, width: 0, height: 0 });
    window.electronAPI?.notifySelectionDisplayActive(displayId);
  };

  const onMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!dragging || !origin) return;
    setSelection(normalizeSelectionRect(origin.x, origin.y, e.clientX, e.clientY));
  };

  const onMouseUp = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!dragging || !origin) return;
    setDragging(false);
    const nextRect = normalizeSelectionRect(origin.x, origin.y, e.clientX, e.clientY);
    setSelection(nextRect);
    if (!isValidSelectionRect(nextRect)) {
      setWarning(
        `Vùng chọn quá nhỏ (${Math.round(nextRect.width)}×${Math.round(
          nextRect.height
        )}). Hãy kéo rộng hơn hoặc nhấn Esc để huỷ.`
      );
    }
  };

  const hasVisibleBox = selection && selection.width > 1 && selection.height > 1;
  const physicalW = selection ? Math.round(selection.width * scaleFactor) : 0;
  const physicalH = selection ? Math.round(selection.height * scaleFactor) : 0;

  return (
    <div
      onMouseDown={onMouseDown}
      onMouseMove={onMouseMove}
      onMouseUp={onMouseUp}
      style={{
        position: 'fixed',
        inset: 0,
        cursor: 'crosshair',
        backgroundColor: hasVisibleBox ? 'transparent' : 'rgba(8, 10, 16, 0.38)',
      }}
    >
      {/* Top center floating guide */}
      <div
        onMouseDown={(e) => e.stopPropagation()}
        style={{
          position: 'fixed',
          top: 18,
          left: '50%',
          transform: 'translateX(-50%)',
          zIndex: 30,
          display: 'flex',
          alignItems: 'center',
          gap: 12,
          padding: '8px 16px',
          borderRadius: 999,
          backgroundColor: 'rgba(17, 19, 24, 0.88)',
          border: '1px solid rgba(124, 131, 255, 0.45)',
          color: '#f2f4f8',
          fontSize: 13,
          boxShadow: '0 8px 24px rgba(0, 0, 0, 0.45)',
          whiteSpace: 'nowrap',
        }}
      >
        <strong style={{ color: '#7c83ff' }}>Chọn vùng chụp</strong>
        <span style={{ opacity: 0.7 }}>|</span>
        <span>
          {hasVisibleBox
            ? 'Nhấn Enter để xác nhận · Kéo lại để chỉnh · Esc để huỷ'
            : `Kéo chuột trái trên ${displayLabel} để khoanh vùng · Esc để huỷ`}
        </span>
      </div>

      {/* Warning banner if selection is too small */}
      {warning && (
        <div
          onMouseDown={(e) => e.stopPropagation()}
          style={{
            position: 'fixed',
            top: 64,
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 30,
            padding: '7px 14px',
            borderRadius: 8,
            backgroundColor: 'rgba(185, 28, 28, 0.92)',
            color: '#ffffff',
            fontSize: 12.5,
            fontWeight: 500,
            boxShadow: '0 6px 18px rgba(0,0,0,0.4)',
          }}
        >
          {warning}
        </div>
      )}

      {/* Selected clear cutout rectangle */}
      {hasVisibleBox && selection && (
        <div
          style={{
            position: 'fixed',
            left: selection.x,
            top: selection.y,
            width: selection.width,
            height: selection.height,
            border: '2px solid #7c83ff',
            boxShadow: '0 0 0 99999px rgba(8, 10, 16, 0.44)',
            pointerEvents: 'none',
            boxSizing: 'border-box',
          }}
        >
          {/* Size badge */}
          <div
            style={{
              position: 'absolute',
              top: selection.y > 32 ? -28 : 6,
              left: 0,
              padding: '2px 8px',
              borderRadius: 6,
              backgroundColor: 'rgba(17, 19, 24, 0.9)',
              border: '1px solid rgba(124, 131, 255, 0.5)',
              color: '#f2f4f8',
              fontSize: 11.5,
              fontFamily: 'Cascadia Code, Consolas, monospace',
              whiteSpace: 'nowrap',
            }}
          >
            {physicalW} × {physicalH} px
            {scaleFactor !== 1 ? ` (${Math.round(scaleFactor * 100)}%)` : ''}
          </div>
        </div>
      )}

      {/* Quick confirm / cancel buttons near selection once finished dragging */}
      {!dragging && hasVisibleBox && selection && isValidSelectionRect(selection) && (
        <div
          onMouseDown={(e) => e.stopPropagation()}
          style={{
            position: 'fixed',
            left: Math.min(window.innerWidth - 220, Math.max(12, selection.x)),
            top:
              selection.y + selection.height + 48 < window.innerHeight
                ? selection.y + selection.height + 10
                : Math.max(60, selection.y - 44),
            zIndex: 35,
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            padding: '5px 8px',
            borderRadius: 10,
            backgroundColor: 'rgba(17, 19, 24, 0.92)',
            border: '1px solid rgba(255, 255, 255, 0.14)',
            boxShadow: '0 8px 24px rgba(0, 0, 0, 0.45)',
          }}
        >
          <button
            type="button"
            onClick={handleConfirm}
            style={{
              padding: '5px 12px',
              borderRadius: 6,
              border: 'none',
              backgroundColor: '#7c83ff',
              color: '#ffffff',
              fontSize: 12.5,
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            Chụp (Enter)
          </button>
          <button
            type="button"
            onClick={handleCancel}
            style={{
              padding: '5px 10px',
              borderRadius: 6,
              border: '1px solid rgba(255, 255, 255, 0.2)',
              backgroundColor: 'transparent',
              color: '#e5e7eb',
              fontSize: 12.5,
              cursor: 'pointer',
            }}
          >
            Huỷ (Esc)
          </button>
        </div>
      )}
    </div>
  );
};

const rootEl = document.getElementById('selection-root');
if (rootEl) {
  ReactDOM.createRoot(rootEl).render(<SelectionOverlayApp />);
}
