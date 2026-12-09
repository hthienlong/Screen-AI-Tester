import React from 'react';
import type { NavSection } from '../../shared/types/app';
import appIconUrl from '../../../assets/icon.png';

interface SidebarProps {
  activeSection: NavSection;
  onSelectSection: (section: NavSection) => void;
  appVersion: string;
  assistantEnabled: boolean;
  onToggleAssistant: (enabled: boolean) => void;
  hasAvailableUpdate?: boolean;
}

interface NavItemConfig {
  id: NavSection;
  label: string;
  icon: React.ReactNode;
}

const NAV_ITEMS: NavItemConfig[] = [
  {
    id: 'dashboard',
    label: 'Tổng quan',
    icon: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <rect x="3" y="3" width="7" height="7" rx="1.5" />
        <rect x="14" y="3" width="7" height="7" rx="1.5" />
        <rect x="3" y="14" width="7" height="7" rx="1.5" />
        <rect x="14" y="14" width="7" height="7" rx="1.5" />
      </svg>
    ),
  },
  {
    id: 'ai-config',
    label: 'Cấu hình AI',
    icon: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <path d="M12 2L15 8L21 9L16.5 14L17.5 20L12 17L6.5 20L7.5 14L3 9L9 8L12 2Z" />
      </svg>
    ),
  },
  {
    id: 'input-settings',
    label: 'Phím tắt & Chuột',
    icon: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <rect x="2" y="6" width="20" height="12" rx="2" />
        <path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M8 14h8" />
      </svg>
    ),
  },
  {
    id: 'screenshot-settings',
    label: 'Chụp màn hình',
    icon: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <rect x="3" y="4" width="18" height="14" rx="2" />
        <path d="M8 21h8M12 18v3" />
      </svg>
    ),
  },
  {
    id: 'overlay-settings',
    label: 'Lớp phủ nổi',
    icon: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <rect x="4" y="4" width="16" height="16" rx="2" />
        <rect x="10" y="7" width="7" height="5" rx="1" />
      </svg>
    ),
  },
  {
    id: 'about',
    label: 'Giới thiệu',
    icon: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <circle cx="12" cy="12" r="9" />
        <path d="M12 16v-4M12 8h.01" />
      </svg>
    ),
  },
];

export const Sidebar: React.FC<SidebarProps> = ({
  activeSection,
  onSelectSection,
  appVersion,
  assistantEnabled,
  onToggleAssistant,
  hasAvailableUpdate = false,
}) => {
  return (
    <aside className="sidebar" aria-label="Điều hướng chính">
      <div>
        <div className="brand-header">
          <img
            src={appIconUrl}
            alt="Screen AI Tester"
            className="brand-avatar"
            draggable={false}
          />
          <div>
            <div className="brand-title">Screen AI Tester</div>
            <div className="brand-subtitle">Trợ lý AI màn hình Windows</div>
          </div>
        </div>

        <nav className="nav-list">
          {NAV_ITEMS.map((item) => {
            const isActive = item.id === activeSection;
            return (
              <button
                key={item.id}
                type="button"
                className={`nav-item${isActive ? ' active' : ''}`}
                aria-current={isActive ? 'page' : undefined}
                onClick={() => onSelectSection(item.id)}
              >
                <span className="nav-icon" aria-hidden="true">
                  {item.icon}
                </span>
                <span>{item.label}</span>
                {item.id === 'about' && hasAvailableUpdate && (
                  <span className="nav-update-dot" title="Có bản cập nhật mới" aria-label="Có bản cập nhật mới" />
                )}
              </button>
            );
          })}
        </nav>
      </div>

      <div className="sidebar-footer">
        <button
          type="button"
          className={`phase-pill${assistantEnabled ? '' : ' muted'}`}
          style={{
            width: '100%',
            justifyContent: 'space-between',
            padding: '7px 11px',
            borderColor: assistantEnabled
              ? 'color-mix(in srgb, var(--success) 45%, transparent)'
              : 'var(--border-subtle)',
          }}
          onClick={() => onToggleAssistant(!assistantEnabled)}
          title="Bật hoặc tắt nhanh toàn bộ phím tắt và nút chuột chụp màn hình"
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
            <span
              className={`status-dot ${assistantEnabled ? 'success' : 'warning'}`}
              aria-hidden="true"
            />
            <strong>{assistantEnabled ? 'Trợ lý: Đang BẬT' : 'Trợ lý: Đang TẮT'}</strong>
          </span>
          <span style={{ fontSize: 11, opacity: 0.75 }}>{assistantEnabled ? 'Tắt' : 'Bật'}</span>
        </button>
        <div className="sidebar-version-row">
          <span>Phiên bản</span>
          <code>v{appVersion}</code>
        </div>
      </div>
    </aside>
  );
};
