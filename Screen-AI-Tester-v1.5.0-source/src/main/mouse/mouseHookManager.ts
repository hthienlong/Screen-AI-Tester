import { app } from 'electron';
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { MouseInputMode } from '../../shared/types/app';
import type { MouseButtonCode, MouseHookState } from '../../shared/types/input';

export interface MouseHookCallbacks {
  onInput: (button: MouseButtonCode, swallowed: boolean, timestamp: number) => void;
  onCaptured: (button: MouseButtonCode, timestamp: number) => void;
  onTest: (button: MouseButtonCode, swallowed: boolean, timestamp: number) => void;
  onStateChange: (state: MouseHookState, errorMessage?: string) => void;
}

interface HelperConfigState {
  enabled: boolean;
  mode: MouseInputMode;
  captureMode: boolean;
  testMode: boolean;
  boundButtons: string[];
}

export class MouseHookManager {
  private child: ChildProcessWithoutNullStreams | null = null;
  private stdoutBuffer = '';
  private state: MouseHookState = 'disabled';
  private errorMessage: string | undefined;
  private disposed = false;
  private restartCount = 0;
  private restartTimer: NodeJS.Timeout | null = null;

  private config: HelperConfigState = {
    enabled: true,
    mode: 'exclusive',
    captureMode: false,
    testMode: false,
    boundButtons: [],
  };

  constructor(private readonly callbacks: MouseHookCallbacks) {}

  private resolveHelperPath(): string | null {
    const candidates: string[] = [];
    if (app.isPackaged) {
      candidates.push(path.join(process.resourcesPath, 'bin', 'mouse-hook-helper.exe'));
    }
    candidates.push(path.join(app.getAppPath(), 'resources', 'bin', 'mouse-hook-helper.exe'));
    candidates.push(path.resolve(__dirname, '../../../../resources/bin/mouse-hook-helper.exe'));

    for (const candidate of candidates) {
      if (fs.existsSync(candidate)) {
        return candidate;
      }
    }
    return null;
  }

  public getState(): { state: MouseHookState; errorMessage?: string } {
    return { state: this.state, errorMessage: this.errorMessage };
  }

  public updateConfig(next: Partial<HelperConfigState>): void {
    this.config = {
      ...this.config,
      ...next,
    };

    const needsRunning = this.config.enabled || this.config.captureMode || this.config.testMode;

    if (!needsRunning) {
      this.stopHelper('disabled');
      return;
    }

    if (!this.child) {
      this.startHelper();
    } else {
      this.sendConfigLine();
    }
  }

  private setState(state: MouseHookState, errorMessage?: string): void {
    if (this.state === state && this.errorMessage === errorMessage) return;
    this.state = state;
    this.errorMessage = errorMessage;
    this.callbacks.onStateChange(state, errorMessage);
  }

  private startHelper(): void {
    if (this.disposed || this.child) return;

    if (process.platform !== 'win32') {
      this.setState('error', 'Global Mouse Hook chỉ hỗ trợ trên hệ điều hành Windows.');
      return;
    }

    const helperPath = this.resolveHelperPath();
    if (!helperPath) {
      this.setState(
        'error',
        'Không tìm thấy tiến trình mouse-hook-helper.exe. Hãy chạy lại lệnh "npm run build:helper".'
      );
      return;
    }

    this.setState('starting');
    this.stdoutBuffer = '';

    try {
      const child = spawn(helperPath, [], {
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'pipe'],
      });

      this.child = child;

      child.stdout.setEncoding('utf8');
      child.stdout.on('data', (chunk: string) => {
        this.handleStdoutChunk(chunk);
      });

      child.stderr.setEncoding('utf8');
      child.stderr.on('data', (chunk: string) => {
        console.error('[MouseHookHelper stderr]', chunk.trim());
      });

      child.on('error', (err) => {
        console.error('[MouseHookHelper error]', err);
        this.child = null;
        this.setState('error', `Không thể khởi chạy Mouse Hook Helper: ${err.message}`);
      });

      child.on('exit', (code, signal) => {
        const wasCurrent = this.child === child;
        if (wasCurrent) {
          this.child = null;
        }

        if (this.disposed) return;

        const stillNeeded = this.config.enabled || this.config.captureMode || this.config.testMode;
        if (!stillNeeded) {
          this.setState('disabled');
          return;
        }

        if (code !== 0) {
          this.setState(
            'error',
            `Tiến trình bắt chuột dừng bất ngờ (mã ${code ?? signal ?? 'unknown'}).`
          );
          if (this.restartCount < 2) {
            this.restartCount += 1;
            this.restartTimer = setTimeout(() => {
              this.startHelper();
            }, 1000);
          }
        }
      });

      this.sendConfigLine();
    } catch (err) {
      this.child = null;
      this.setState(
        'error',
        err instanceof Error
          ? `Lỗi khởi động Mouse Hook: ${err.message}`
          : 'Lỗi không xác định khi khởi động Mouse Hook.'
      );
    }
  }

  private sendConfigLine(): void {
    if (!this.child || !this.child.stdin.writable) return;

    const buttons = Array.from(
      new Set(this.config.boundButtons.map((b) => b.trim().toUpperCase()).filter(Boolean))
    ).join(',');

    const line = [
      'CONFIG',
      `enabled=${this.config.enabled ? 1 : 0}`,
      `mode=${this.config.mode}`,
      `capture=${this.config.captureMode ? 1 : 0}`,
      `test=${this.config.testMode ? 1 : 0}`,
      `buttons=${buttons}`,
    ].join('|');

    try {
      this.child.stdin.write(`${line}\n`);
    } catch (err) {
      console.error('[MouseHookManager] Failed writing config:', err);
    }
  }

  private handleStdoutChunk(chunk: string): void {
    this.stdoutBuffer += chunk;
    const lines = this.stdoutBuffer.split(/\r?\n/);
    this.stdoutBuffer = lines.pop() ?? '';

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) continue;

      try {
        const msg = JSON.parse(line) as Record<string, unknown>;
        const eventType = msg.event;

        if (eventType === 'ready') {
          this.restartCount = 0;
          this.setState('running');
          this.sendConfigLine();
        } else if (eventType === 'error') {
          const message =
            typeof msg.message === 'string'
              ? msg.message
              : 'Không thể cài đặt Windows Low-Level Mouse Hook.';
          this.setState('error', message);
        } else if (eventType === 'input' && typeof msg.button === 'string') {
          this.callbacks.onInput(
            msg.button,
            Boolean(msg.swallowed),
            typeof msg.timestamp === 'number' ? msg.timestamp : Date.now()
          );
        } else if (eventType === 'captured' && typeof msg.button === 'string') {
          this.callbacks.onCaptured(
            msg.button,
            typeof msg.timestamp === 'number' ? msg.timestamp : Date.now()
          );
        } else if (eventType === 'test' && typeof msg.button === 'string') {
          this.callbacks.onTest(
            msg.button,
            Boolean(msg.swallowed),
            typeof msg.timestamp === 'number' ? msg.timestamp : Date.now()
          );
        }
      } catch (err) {
        console.error('[MouseHookManager] Invalid JSON line from helper:', line, err);
      }
    }
  }

  private stopHelper(nextState: MouseHookState): void {
    if (this.restartTimer) {
      clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }

    const child = this.child;
    this.child = null;

    if (child) {
      try {
        if (child.stdin.writable) {
          child.stdin.write('QUIT\n');
          child.stdin.end();
        }
      } catch {
        // Ignore pipe errors during shutdown
      }

      setTimeout(() => {
        if (!child.killed) {
          try {
            child.kill();
          } catch {
            // Ignore kill error if already exited
          }
        }
      }, 600);
    }

    this.setState(nextState);
  }

  public dispose(): void {
    this.disposed = true;
    this.stopHelper('disabled');
  }
}
