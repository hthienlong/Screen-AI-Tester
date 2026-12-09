import { useCallback, useEffect, useState } from 'react';
import type {
  AiAnalysisMode,
  AiConfigStatus,
  AiRequestSnapshot,
  AiSettings,
  QuotaSnapshot,
  TestConnectionResult,
} from '../../shared/types/ai';

export function useAiManager() {
  const [configStatus, setConfigStatus] = useState<AiConfigStatus | null>(null);
  const [requestSnapshot, setRequestSnapshot] = useState<AiRequestSnapshot | null>(null);
  const [quotaSnapshot, setQuotaSnapshot] = useState<QuotaSnapshot | null>(null);
  const [testingConnection, setTestingConnection] = useState(false);
  const [loadingModels, setLoadingModels] = useState(false);
  const [lastTestResult, setLastTestResult] = useState<TestConnectionResult | null>(null);

  useEffect(() => {
    let active = true;

    async function load() {
      if (!window.electronAPI) return;
      const [cfg, snap, quota] = await Promise.all([
        window.electronAPI.getAiConfigStatus(),
        window.electronAPI.getRequestSnapshot(),
        window.electronAPI.getQuotaSnapshot(),
      ]);
      if (active) {
        setConfigStatus(cfg);
        setRequestSnapshot(snap);
        setQuotaSnapshot(quota);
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
    const unsubQuota = window.electronAPI.onQuotaUpdated((quota) => {
      setQuotaSnapshot(quota);
    });

    return () => {
      active = false;
      unsubReq();
      unsubCfg();
      unsubQuota();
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

  const testConnection = useCallback(
    async (override?: { apiKey?: string; model?: string; strictModel?: boolean }) => {
      setTestingConnection(true);
      try {
        const res = await window.electronAPI.testAiConnection(override);
        setLastTestResult(res);
        return res;
      } finally {
        setTestingConnection(false);
      }
    },
    []
  );

  const fetchModels = useCallback(async (apiKeyOverride?: string) => {
    setLoadingModels(true);
    try {
      return await window.electronAPI.listAiModels(apiKeyOverride);
    } finally {
      setLoadingModels(false);
    }
  }, []);

  const analyzeLastCapture = useCallback(async (analysisMode?: AiAnalysisMode) => {
    const snap = await window.electronAPI.analyzeLastCapture(analysisMode);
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

  const updateQuotaModel = useCallback(
    async (
      modelId: string,
      patch: { usedToday?: number; dailyLimit?: number; clearLock?: boolean }
    ) => {
      const next = await window.electronAPI.updateQuotaModel(modelId, patch);
      setQuotaSnapshot(next);
      return next;
    },
    []
  );

  const resetAllQuota = useCallback(async () => {
    const next = await window.electronAPI.resetAllQuota();
    setQuotaSnapshot(next);
    return next;
  }, []);

  return {
    configStatus,
    requestSnapshot,
    quotaSnapshot,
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
    updateQuotaModel,
    resetAllQuota,
  };
}
