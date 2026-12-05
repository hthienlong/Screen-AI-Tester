import { useCallback, useEffect, useState } from 'react';
import type {
  AiConfigStatus,
  AiRequestSnapshot,
  AiSettings,
  TestConnectionResult,
} from '../../shared/types/ai';

export function useAiManager() {
  const [configStatus, setConfigStatus] = useState<AiConfigStatus | null>(null);
  const [requestSnapshot, setRequestSnapshot] = useState<AiRequestSnapshot | null>(null);
  const [testingConnection, setTestingConnection] = useState(false);
  const [loadingModels, setLoadingModels] = useState(false);
  const [lastTestResult, setLastTestResult] = useState<TestConnectionResult | null>(null);

  useEffect(() => {
    let active = true;

    async function load() {
      if (!window.electronAPI) return;
      const [cfg, snap] = await Promise.all([
        window.electronAPI.getAiConfigStatus(),
        window.electronAPI.getRequestSnapshot(),
      ]);
      if (active) {
        setConfigStatus(cfg);
        setRequestSnapshot(snap);
      }
    }

    void load();

    if (!window.electronAPI) {
      return () => {
        active = false;
      };
    }

    const unsubReq = window.electronAPI.onAiRequestUpdated((snap) => {
      setRequestSnapshot(snap);
    });
    const unsubCfg = window.electronAPI.onAiConfigUpdated((cfg) => {
      setConfigStatus(cfg);
    });

    return () => {
      active = false;
      unsubReq();
      unsubCfg();
    };
  }, []);

  const saveApiKey = useCallback(async (apiKey: string) => {
    const res = await window.electronAPI.saveApiKey(apiKey);
    setConfigStatus(res.status);
    return res;
  }, []);

  const deleteApiKey = useCallback(async () => {
    const next = await window.electronAPI.deleteApiKey();
    setConfigStatus(next);
    setLastTestResult(null);
    return next;
  }, []);

  const updateAiSettings = useCallback(async (patch: Partial<AiSettings>) => {
    const next = await window.electronAPI.updateAiSettings(patch);
    setConfigStatus(next);
    return next;
  }, []);

  const testConnection = useCallback(async (override?: { apiKey?: string; model?: string }) => {
    setTestingConnection(true);
    try {
      const res = await window.electronAPI.testAiConnection(override);
      setLastTestResult(res);
      return res;
    } finally {
      setTestingConnection(false);
    }
  }, []);

  const fetchModels = useCallback(async (apiKeyOverride?: string) => {
    setLoadingModels(true);
    try {
      return await window.electronAPI.listAiModels(apiKeyOverride);
    } finally {
      setLoadingModels(false);
    }
  }, []);

  const analyzeLastCapture = useCallback(async () => {
    const snap = await window.electronAPI.analyzeLastCapture();
    setRequestSnapshot(snap);
    return snap;
  }, []);

  const cancelRequest = useCallback(async () => {
    const snap = await window.electronAPI.cancelActiveRequest();
    setRequestSnapshot(snap);
    return snap;
  }, []);

  const retryRequest = useCallback(async () => {
    const snap = await window.electronAPI.retryLastRequest();
    setRequestSnapshot(snap);
    return snap;
  }, []);

  return {
    configStatus,
    requestSnapshot,
    testingConnection,
    loadingModels,
    lastTestResult,
    saveApiKey,
    deleteApiKey,
    updateAiSettings,
    testConnection,
    fetchModels,
    analyzeLastCapture,
    cancelRequest,
    retryRequest,
  };
}
