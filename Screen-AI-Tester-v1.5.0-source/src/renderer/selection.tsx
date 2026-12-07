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

  const confirmRect = useCallback((rect: DipRect) => {
    window.electronAPI?.confirmRegionSelection({
      displayId,
      rect: {
        x: Math.round(rect.x),
        y: Math.round(rect.y),
        width: Math.round(rect.width),
        height: Math.round(rect.height),
      },
    });
  }, []);

  const handleCancel = useCallback(() => {
    window.electronAPI?.cancelRegionSelection();
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        handleCancel();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [handleCancel]);

  const onMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button === 2) {
      e.preventDefault();
      handleCancel();
      return;
    }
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
        )}). Tối thiểu ${MIN_SELECTION_DIP_SIZE}×${MIN_SELECTION_DIP_SIZE} px — hãy kéo lại hoặc bấm Esc để huỷ.`
      );
      return;
    }

    // Auto-capture immediately upon releasing mouse drag — no Enter required!
    confirmRect(nextRect);
  };

  const hasVisibleBox = selection && selection.width > 1 && selection.height > 1;
  const physicalW = selection ? Math.round(selection.width * scaleFactor) : 0;
  const physicalH = selection ? Math.round(selection.height * scaleFactor) : 0;

  return (
    <div
      onMouseDown={onMouseDown}
      onMouseMove={onMouseMove}
      onMouseUp={onMouseUp}
      onContextMenu={(e) => {
        e.preventDefault();
        handleCancel();
      }}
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
          {`Kéo chuột trái trên ${displayLabel} — thả chuột là tự chụp ngay · Chuột phải / Esc để huỷ`}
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
    </div>
  );
};

const rootEl = document.getElementById('selection-root');
if (rootEl) {
  ReactDOM.createRoot(rootEl).render(<SelectionOverlayApp />);
}
