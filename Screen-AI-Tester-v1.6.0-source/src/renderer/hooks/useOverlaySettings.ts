import { useCallback, useEffect, useState } from 'react';
import type { OverlaySettings } from '../../shared/types/overlay';

export function useOverlaySettings() {
  const [settings, setSettings] = useState<OverlaySettings | null>(null);

  useEffect(() => {
    let active = true;

    async function load() {
      if (!window.electronAPI) return;
      const cfg = await window.electronAPI.getOverlaySettings();
      if (active) setSettings(cfg);
    }

    void load();

    if (!window.electronAPI) {
      return () => {
        active = false;
      };
    }

    // Sync when user drags or resizes the floating overlay directly
    const unsub = window.electronAPI.onOverlayStateUpdated((state) => {
      setSettings(state.settings);
    });

    return () => {
      active = false;
      unsub();
    };
  }, []);

  const updateSettings = useCallback(async (patch: Partial<OverlaySettings>) => {
    const next = await window.electronAPI.updateOverlaySettings(patch);
    setSettings(next);
    return next;
  }, []);

  const resetSettings = useCallback(async () => {
    const next = await window.electronAPI.resetOverlaySettings();
    setSettings(next);
    return next;
  }, []);

  const showDemo = useCallback(async () => {
    await window.electronAPI.showOverlayDemo();
  }, []);

  const dismissOverlay = useCallback(async () => {
    await window.electronAPI.dismissOverlay();
  }, []);

  const toggleOverlay = useCallback(async () => {
    await window.electronAPI.toggleOverlay();
  }, []);

  const testWindowsNotification = useCallback(async () => {
    return window.electronAPI.testWindowsNotification();
  }, []);

  return {
    settings,
    updateSettings,
    resetSettings,
    showDemo,
    dismissOverlay,
    toggleOverlay,
    testWindowsNotification,
  };
}
