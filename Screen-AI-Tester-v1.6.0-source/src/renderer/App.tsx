import React, { useState } from 'react';
import type { NavSection } from '../shared/types/app';
import { Sidebar } from './components/Sidebar';
import { UpdateBanner } from './components/UpdateBanner';
import { WelcomeWizard } from './components/WelcomeWizard';
import { useAppInfo } from './hooks/useAppInfo';
import { useTheme } from './hooks/useTheme';
import { useGeneralSettings } from './hooks/useGeneralSettings';
import { useInputManager } from './hooks/useInputManager';
import { useCaptureManager } from './hooks/useCaptureManager';
import { useAiManager } from './hooks/useAiManager';
import { useOverlaySettings } from './hooks/useOverlaySettings';
import { useUpdater } from './hooks/useUpdater';
import { DashboardPage } from './pages/DashboardPage';
import { AiConfigPage } from './pages/AiConfigPage';
import { InputSettingsPage } from './pages/InputSettingsPage';
import { ScreenshotSettingsPage } from './pages/ScreenshotSettingsPage';
import { OverlaySettingsPage } from './pages/OverlaySettingsPage';
import { AboutPage } from './pages/AboutPage';

export const App: React.FC = () => {
  const [activeSection, setActiveSection] = useState<NavSection>('dashboard');
  const [forceWelcomeOpen, setForceWelcomeOpen] = useState(false);

  const { appInfo, dashboardStatus, loading, error } = useAppInfo();
  const { theme, setTheme } = useTheme();
  const generalMgr = useGeneralSettings();
  const inputMgr = useInputManager();
  const captureMgr = useCaptureManager();
  const aiMgr = useAiManager();
  const overlayMgr = useOverlaySettings();
  const updater = useUpdater();

  const hasAnySavedApiKey = Boolean(
    aiMgr.configStatus?.hasApiKey ||
      aiMgr.configStatus?.providerKeyStatus?.gemini.hasApiKey ||
      aiMgr.configStatus?.providerKeyStatus?.claude.hasApiKey ||
      aiMgr.configStatus?.providerKeyStatus?.custom.hasApiKey
  );

  const shouldShowWelcome =
    forceWelcomeOpen ||
    Boolean(
      aiMgr.configStatus &&
        generalMgr.settings &&
        !hasAnySavedApiKey &&
        !generalMgr.settings.onboardingCompleted
    );

  const handleCompleteWelcome = async () => {
    setForceWelcomeOpen(false);
    await generalMgr.updateSettings({ onboardingCompleted: true });
    setActiveSection('dashboard');
  };

  const renderContent = () => {
    if (loading) {
      return (
        <div className="page-container">
          <div className="card">
            <h2 className="card-title">Đang khởi tạo Screen AI Tester...</h2>
            <p className="page-description">Đang tải thông tin hệ thống từ Main Process.</p>
          </div>
        </div>
      );
    }

    if (error || !appInfo || !dashboardStatus) {
      return (
        <div className="page-container">
          <div className="card">
            <h2 className="card-title">Không thể tải thông tin ứng dụng</h2>
            <p className="page-description">{error ?? 'Lỗi không xác định.'}</p>
          </div>
        </div>
      );
    }

    switch (activeSection) {
      case 'dashboard':
        return (
          <DashboardPage
            appInfo={appInfo}
            status={dashboardStatus}
            assistantEnabled={generalMgr.settings?.assistantEnabled ?? true}
            onToggleAssistant={(enabled) =>
              void generalMgr.updateSettings({ assistantEnabled: enabled })
            }
            inputStatus={inputMgr.status}
            aiConfig={aiMgr.configStatus}
            aiRequest={aiMgr.requestSnapshot}
            lastTrigger={inputMgr.triggerLogs[0] ?? null}
            onOpenInputSettings={() => setActiveSection('input-settings')}
            onOpenAiConfig={() => setActiveSection('ai-config')}
          />
        );

      case 'ai-config':
        return (
          <AiConfigPage
            configStatus={aiMgr.configStatus}
            requestSnapshot={aiMgr.requestSnapshot}
            quotaSnapshot={aiMgr.quotaSnapshot}
            testingConnection={aiMgr.testingConnection}
            loadingModels={aiMgr.loadingModels}
            lastTestResult={aiMgr.lastTestResult}
            hasLastCapture={Boolean(captureMgr.lastCapture)}
            onSaveApiKey={aiMgr.saveApiKey}
            onDeleteApiKey={aiMgr.deleteApiKey}
            onUpdateSettings={aiMgr.updateAiSettings}
            onTestConnection={aiMgr.testConnection}
            onFetchModels={aiMgr.fetchModels}
            onAnalyzeLastCapture={aiMgr.analyzeLastCapture}
            onCancelRequest={aiMgr.cancelRequest}
            onRetryRequest={aiMgr.retryRequest}
            onUpdateQuotaModel={aiMgr.updateQuotaModel}
            onResetAllQuota={aiMgr.resetAllQuota}
          />
        );

      case 'input-settings':
        return (
          <InputSettingsPage
            status={inputMgr.status}
            triggerLogs={inputMgr.triggerLogs}
            mouseTestLogs={inputMgr.mouseTestLogs}
            lastCapturedMouse={inputMgr.lastCapturedMouse}
            onSaveBinding={inputMgr.saveBinding}
            onRemoveBinding={inputMgr.removeBinding}
            onSetMouseConfig={inputMgr.setMouseConfig}
            onResetDefaults={inputMgr.resetDefaults}
            onClearLogs={inputMgr.clearLogs}
            onClearCapturedMouse={inputMgr.clearCapturedMouse}
          />
        );

      case 'screenshot-settings':
        return (
          <ScreenshotSettingsPage
            settings={captureMgr.settings}
            displays={captureMgr.displays.length > 0 ? captureMgr.displays : appInfo.displays}
            lastCapture={captureMgr.lastCapture}
            lastError={captureMgr.lastError}
            capturing={captureMgr.capturing}
            onRefreshDisplays={captureMgr.refreshDisplays}
            onUpdateSettings={captureMgr.updateSettings}
            onCaptureFullscreen={captureMgr.runFullscreenCapture}
            onCaptureRegion={captureMgr.runRegionCapture}
            onClearPreview={captureMgr.clearPreview}
          />
        );

      case 'overlay-settings':
        return (
          <OverlaySettingsPage
            settings={overlayMgr.settings}
            onUpdateSettings={overlayMgr.updateSettings}
            onResetSettings={overlayMgr.resetSettings}
            onShowDemo={overlayMgr.showDemo}
            onToggleOverlay={overlayMgr.toggleOverlay}
            onTestNotification={overlayMgr.testWindowsNotification}
          />
        );

      case 'about':
        return (
          <AboutPage
            appInfo={appInfo}
            theme={theme}
            generalSettings={generalMgr.settings}
            updateStatus={updater.status}
            onChangeTheme={setTheme}
            onUpdateGeneralSettings={generalMgr.updateSettings}
            onOpenWelcomeWizard={() => setForceWelcomeOpen(true)}
            onOpenDataDir={generalMgr.openDataDir}
            onQuitCompletely={generalMgr.quitCompletely}
            onCheckUpdates={updater.checkForUpdates}
            onDownloadAndInstallUpdate={updater.downloadAndInstall}
            onCancelUpdateDownload={updater.cancelDownload}
            onOpenReleasePage={updater.openReleasePage}
          />
        );
    }
  };

  return (
    <div className="app-shell">
      <Sidebar
        activeSection={activeSection}
        onSelectSection={setActiveSection}
        appVersion={appInfo?.version ?? '1.5.0'}
        assistantEnabled={generalMgr.settings?.assistantEnabled ?? true}
        onToggleAssistant={(enabled) =>
          void generalMgr.updateSettings({ assistantEnabled: enabled })
        }
        hasAvailableUpdate={
          updater.status?.phase === 'available' ||
          updater.status?.phase === 'downloading' ||
          updater.status?.phase === 'ready'
        }
      />
      <main className="main-content">
        <div className="update-banner-slot">
          <UpdateBanner
            status={updater.status}
            dismissed={updater.dismissedBanner}
            onDismiss={updater.dismissBanner}
            onDownloadAndInstall={updater.downloadAndInstall}
            onCancelDownload={updater.cancelDownload}
            onOpenReleasePage={updater.openReleasePage}
          />
        </div>
        {renderContent()}
      </main>

      {shouldShowWelcome && aiMgr.configStatus && (
        <WelcomeWizard
          aiConfig={aiMgr.configStatus}
          testingConnection={aiMgr.testingConnection}
          loadingModels={aiMgr.loadingModels}
          onSaveApiKey={aiMgr.saveApiKey}
          onUpdateAiSettings={aiMgr.updateAiSettings}
          onTestConnection={aiMgr.testConnection}
          onFetchModels={aiMgr.fetchModels}
          onComplete={handleCompleteWelcome}
        />
      )}
    </div>
  );
};
