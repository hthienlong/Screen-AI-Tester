import { useCallback, useEffect, useState } from 'react';
import type { UpdateStatusPayload } from '../../shared/types/update';

export interface UseUpdaterResult {
  status: UpdateStatusPayload | null;
  dismissedBanner: boolean;
  dismissBanner: () => void;
  checkForUpdates: () => Promise<UpdateStatusPayload | null>;
  downloadAndInstall: () => Promise<UpdateStatusPayload | null>;
  cancelDownload: () => Promise<void>;
  openReleasePage: () => Promise<void>;
}

export function useUpdater(): UseUpdaterResult {
  const [status, setStatus] = useState<UpdateStatusPayload | null>(null);
  const [dismissedVersion, setDismissedVersion] = useState<string | null>(null);

  useEffect(() => {
    const api = window.electronAPI;
    if (!api) return;

    let mounted = true;
    void api
      .getUpdateStatus()
      .then((initial) => {
        if (mounted) {
          setStatus(initial);
        }
      })
      .catch(() => {
        // Ignore startup read errors
      });

    const unsub = api.onUpdateStatusChanged((next) => {
      if (mounted) {
        setStatus(next);
      }
    });

    return () => {
      mounted = false;
      unsub();
    };
  }, []);

  const dismissBanner = useCallback(() => {
    if (status?.latestVersion) {
      setDismissedVersion(status.latestVersion);
    }
  }, [status?.latestVersion]);

  const checkForUpdates = useCallback(async () => {
    const api = window.electronAPI;
    if (!api) return null;
    setDismissedVersion(null);
    const next = await api.checkForUpdates();
    setStatus(next);
    return next;
  }, []);

  const downloadAndInstall = useCallback(async () => {
    const api = window.electronAPI;
    if (!api) return null;
    const next = await api.downloadAndInstallUpdate();
    setStatus(next);
    return next;
  }, []);

  const cancelDownload = useCallback(async () => {
    const api = window.electronAPI;
    if (!api) return;
    await api.cancelUpdateDownload();
  }, []);

  const openReleasePage = useCallback(async () => {
    const api = window.electronAPI;
    if (!api) return;
    await api.openUpdateReleasePage();
  }, []);

  const dismissedBanner = Boolean(
    status?.phase === 'available' &&
      status.latestVersion &&
      dismissedVersion === status.latestVersion
  );

  return {
    status,
    dismissedBanner,
    dismissBanner,
    checkForUpdates,
    downloadAndInstall,
    cancelDownload,
    openReleasePage,
  };
}
