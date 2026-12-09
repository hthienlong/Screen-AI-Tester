import { app, nativeImage, Notification } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import type { AiRequestSnapshot } from '../../shared/types/ai';
import type { OverlaySettings } from '../../shared/types/overlay';

function resolveNotificationIconPath(): string | undefined {
  const candidates = [
    path.join(process.resourcesPath, 'assets', 'icon.png'),
    path.join(app.getAppPath(), 'assets', 'icon.png'),
    path.resolve(__dirname, '../../../../assets/icon.png'),
  ];
  return candidates.find((p) => fs.existsSync(p));
}

function truncateText(text: string, maxLen: number): string {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (cleaned.length <= maxLen) return cleaned;
  return `${cleaned.slice(0, maxLen - 1)}…`;
}

export class NotificationService {
  private activeNotification: Notification | null = null;

  public isSupported(): boolean {
    try {
      return Notification.isSupported();
    } catch {
      return false;
    }
  }

  public notifyAiResult(
    snapshot: AiRequestSnapshot,
    settings: OverlaySettings,
    onClick?: () => void
  ): boolean {
    if (!this.isSupported()) return false;

    let title = 'Screen AI Tester';
    let body = '';

    if (snapshot.state === 'success' && snapshot.result) {
      const res = snapshot.result;
      if (res.success) {
        title = `Đáp án: ${truncateText(res.answer || 'Đã có kết quả', 64)}`;
        const parts: string[] = [];
        if (res.answer_content && res.answer_content.trim() !== res.answer.trim()) {
          parts.push(truncateText(res.answer_content, 120));
        }
        if (settings.showExplanation && res.explanation) {
          parts.push(truncateText(res.explanation, 160));
        }
        body =
          parts.length > 0
            ? parts.join('\n')
            : res.question
            ? truncateText(res.question, 140)
            : 'Nhấn để xem chi tiết kết quả.';
      } else {
        title = 'Không nhận diện được câu hỏi';
        body = truncateText(
          res.explanation || 'Ảnh chụp không chứa câu hỏi rõ ràng để phân tích.',
          180
        );
      }
    } else if (snapshot.state === 'error' && snapshot.error) {
      title = 'Lỗi phân tích AI';
      body = truncateText(snapshot.error.message, 180);
    } else {
      return false;
    }

    return this.showToast(title, body, settings.windowsNotificationSilent, onClick);
  }

  public sendDemoNotification(silent: boolean, onClick?: () => void): {
    ok: boolean;
    error?: string;
  } {
    if (!this.isSupported()) {
      return {
        ok: false,
        error: 'Hệ điều hành hiện không hỗ trợ thông báo gốc (Windows Toast Notification).',
      };
    }

    const shown = this.showToast(
      'Đáp án: D',
      '3, 4, 8 — Thông báo Windows kiểu Zalo đã hoạt động! Nhấn vào thông báo để xem lại đáp án.',
      silent,
      onClick
    );

    return shown
      ? { ok: true }
      : {
          ok: false,
          error:
            'Không thể gửi thông báo Windows. Hãy kiểm tra Windows Settings → System → Notifications (và tắt Do Not Disturb / Focus Assist).',
        };
  }

  private showToast(
    title: string,
    body: string,
    silent: boolean,
    onClick?: () => void
  ): boolean {
    try {
      const iconPath = resolveNotificationIconPath();
      const icon = iconPath ? nativeImage.createFromPath(iconPath) : undefined;

      if (this.activeNotification) {
        try {
          this.activeNotification.close();
        } catch {
          // Ignore close errors
        }
      }

      const notification = new Notification({
        title,
        body,
        icon,
        silent,
      });

      if (onClick) {
        notification.on('click', () => {
          onClick();
        });
      }

      this.activeNotification = notification;
      notification.show();
      return true;
    } catch (err) {
      console.error('[NotificationService] Failed to show Windows toast:', err);
      return false;
    }
  }
}
