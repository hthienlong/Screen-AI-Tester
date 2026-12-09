import { useCallback, useEffect, useState } from 'react';
import type { GeneralSettings } from '../../shared/types/app';

export function useGeneralSettings() {
  const [settings, setSettings] = useState<GeneralSettings | null>(null);

  useEffect(() => {
    let active = true;
    async function load() {
      if (!window.electronAPI) return;
      const cfg = await window.electronAPI.getGeneralSettings();
      if (active) setSettings(cfg);
    }
    void load();

    if (!window.electronAPI) {
      return () => {
        active = false;
      };
    }

    const unsub = window.electronAPI.onGeneralSettingsUpdated((next) => {
      setSettings(next);
    });

    return () => {
      active = false;
      unsub();
    };
  }, []);

  const updateSettings = useCallback(async (patch: Partial<GeneralSettings>) => {
    const next = await window.electronAPI.updateGeneralSettings(patch);
    setSettings(next);
    return next;
  }, []);

  const quitCompletely = useCallback(async () => {
    await window.electronAPI.quitAppCompletely();
  }, []);

  const openDataDir = useCallback(async () => {
    await window.electronAPI.openDataDirectory();
  }, []);

  return {
    settings,
    updateSettings,
    quitCompletely,
    openDataDir,
  };
}
