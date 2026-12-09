import { useCallback, useEffect, useState } from 'react';
import type { InputActionId, MouseInputMode } from '../../shared/types/app';
import type {
  InputDeviceType,
  InputMutationResult,
  InputRuntimeStatus,
  InputTriggeredEvent,
  MouseCapturedEvent,
  MouseTestEvent,
} from '../../shared/types/input';

const MAX_LOG_ITEMS = 12;

export function useInputManager() {
  const [status, setStatus] = useState<InputRuntimeStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [triggerLogs, setTriggerLogs] = useState<InputTriggeredEvent[]>([]);
  const [mouseTestLogs, setMouseTestLogs] = useState<MouseTestEvent[]>([]);
  const [lastCapturedMouse, setLastCapturedMouse] = useState<MouseCapturedEvent | null>(null);

  useEffect(() => {
    let active = true;

    async function init() {
      try {
        if (!window.electronAPI) return;
        const runtime = await window.electronAPI.getInputStatus();
        if (active) {
          setStatus(runtime);
          setLoading(false);
        }
      } catch {
        if (active) setLoading(false);
      }
    }

    void init();

    if (!window.electronAPI) {
      return () => {
        active = false;
      };
    }

    const unsubStatus = window.electronAPI.onInputStatusChanged((nextStatus) => {
      setStatus(nextStatus);
    });

    const unsubTrigger = window.electronAPI.onInputTriggered((event) => {
      setTriggerLogs((prev) => [event, ...prev].slice(0, MAX_LOG_ITEMS));
    });

    const unsubCaptured = window.electronAPI.onMouseCaptured((event) => {
      setLastCapturedMouse(event);
    });

    const unsubTest = window.electronAPI.onMouseTest((event) => {
      setMouseTestLogs((prev) => [event, ...prev].slice(0, MAX_LOG_ITEMS));
    });

    return () => {
      active = false;
      unsubStatus();
      unsubTrigger();
      unsubCaptured();
      unsubTest();
    };
  }, []);

  const saveBinding = useCallback(
    async (payload: {
      action: InputActionId;
      type: InputDeviceType;
      code: string;
      replaceBindingId?: string;
    }): Promise<InputMutationResult> => {
      const result = await window.electronAPI.saveInputBinding(payload);
      setStatus(result.status);
      return result;
    },
    []
  );

  const removeBinding = useCallback(async (bindingId: string): Promise<InputMutationResult> => {
    const result = await window.electronAPI.removeInputBinding(bindingId);
    setStatus(result.status);
    return result;
  }, []);

  const setMouseConfig = useCallback(
    async (payload: {
      mouseEnabled?: boolean;
      mouseMode?: MouseInputMode;
    }): Promise<InputMutationResult> => {
      const result = await window.electronAPI.setMouseConfig(payload);
      setStatus(result.status);
      return result;
    },
    []
  );

  const resetDefaults = useCallback(
    async (scope: 'all' | 'keyboard' | 'mouse'): Promise<InputMutationResult> => {
      const result = await window.electronAPI.resetInputDefaults(scope);
      setStatus(result.status);
      return result;
    },
    []
  );

  const clearLogs = useCallback(() => {
    setTriggerLogs([]);
    setMouseTestLogs([]);
  }, []);

  const clearCapturedMouse = useCallback(() => {
    setLastCapturedMouse(null);
  }, []);

  return {
    status,
    loading,
    triggerLogs,
    mouseTestLogs,
    lastCapturedMouse,
    saveBinding,
    removeBinding,
    setMouseConfig,
    resetDefaults,
    clearLogs,
    clearCapturedMouse,
  };
}
