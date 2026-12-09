import { useCallback, useEffect, useState } from 'react';
import type { DisplayInfo } from '../../shared/types/app';
import type {
  CaptureFailure,
  CaptureOutcome,
  CaptureResult,
  ScreenshotSettings,
} from '../../shared/types/capture';

export function useCaptureManager() {
  const [settings, setSettings] = useState<ScreenshotSettings | null>(null);
  const [displays, setDisplays] = useState<DisplayInfo[]>([]);
  const [lastCapture, setLastCapture] = useState<CaptureResult | null>(null);
  const [lastError, setLastError] = useState<CaptureFailure | null>(null);
  const [capturing, setCapturing] = useState(false);

  const refreshDisplays = useCallback(async () => {
    if (!window.electronAPI) return;
    const list = await window.electronAPI.getDisplays();
    setDisplays(list);
  }, []);

  useEffect(() => {
    let active = true;

    async function load() {
      if (!window.electronAPI) return;
      const [cfg, disp, last] = await Promise.all([
        window.electronAPI.getScreenshotSettings(),
        window.electronAPI.getDisplays(),
        window.electronAPI.getLastCapture(),
      ]);
      if (active) {
        setSettings(cfg);
        setDisplays(disp);
        setLastCapture(last);
      }
    }

    void load();

    if (!window.electronAPI) {
      return () => {
        active = false;
      };
    }

    const unsub = window.electronAPI.onCaptureCompleted((outcome: CaptureOutcome) => {
      setCapturing(false);
      if (outcome.ok) {
        setLastCapture(outcome);
        setLastError(null);
      } else {
        setLastError(outcome);
      }
    });

    return () => {
      active = false;
      unsub();
    };
  }, []);

  const updateSettings = useCallback(async (patch: Partial<ScreenshotSettings>) => {
    if (!window.electronAPI) return;
    const updated = await window.electronAPI.updateScreenshotSettings(patch);
    setSettings(updated);
  }, []);

  const runFullscreenCapture = useCallback(async () => {
    if (!window.electronAPI) return;
    setCapturing(true);
    setLastError(null);
    const outcome = await window.electronAPI.captureFullscreen();
    setCapturing(false);
    if (outcome.ok) {
      setLastCapture(outcome);
    } else {
      setLastError(outcome);
    }
  }, []);

  const runRegionCapture = useCallback(async () => {
    if (!window.electronAPI) return;
    setCapturing(true);
    setLastError(null);
    const outcome = await window.electronAPI.captureRegion();
    setCapturing(false);
    if (outcome.ok) {
      setLastCapture(outcome);
    } else {
      setLastError(outcome);
    }
  }, []);

  const clearPreview = useCallback(async () => {
    if (!window.electronAPI) return;
    await window.electronAPI.clearLastCapture();
    setLastCapture(null);
    setLastError(null);
  }, []);

  return {
    settings,
    displays,
    lastCapture,
    lastError,
    capturing,
    refreshDisplays,
    updateSettings,
    runFullscreenCapture,
    runRegionCapture,
    clearPreview,
  };
}
