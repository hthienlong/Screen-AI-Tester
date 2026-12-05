import { useEffect, useState } from 'react';
import type { AppInfo, DashboardStatus } from '../../shared/types/app';

interface AppDataState {
  appInfo: AppInfo | null;
  dashboardStatus: DashboardStatus | null;
  loading: boolean;
  error: string | null;
}

export function useAppInfo(): AppDataState {
  const [state, setState] = useState<AppDataState>({
    appInfo: null,
    dashboardStatus: null,
    loading: true,
    error: null,
  });

  useEffect(() => {
    let active = true;

    async function load() {
      try {
        if (!window.electronAPI) {
          throw new Error('Không tìm thấy cầu nối preload (electronAPI).');
        }
        const [appInfo, dashboardStatus] = await Promise.all([
          window.electronAPI.getAppInfo(),
          window.electronAPI.getDashboardStatus(),
        ]);

        if (active) {
          setState({
            appInfo,
            dashboardStatus,
            loading: false,
            error: null,
          });
        }
      } catch (err) {
        if (active) {
          setState({
            appInfo: null,
            dashboardStatus: null,
            loading: false,
            error: err instanceof Error ? err.message : 'Lỗi tải thông tin ứng dụng.',
          });
        }
      }
    }

    void load();
    return () => {
      active = false;
    };
  }, []);

  return state;
}
