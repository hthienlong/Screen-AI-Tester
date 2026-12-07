import { app, safeStorage } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import type { AiProviderId } from '../../shared/types/ai';
import { maskApiKey } from '../../shared/utils/aiValidation';

interface SecretFilePayload {
  version: 1 | 2;
  encrypted: boolean;
  geminiApiKey?: string; // base64 encrypted buffer (DPAPI)
  claudeApiKey?: string; // base64 encrypted buffer (DPAPI)
  customApiKey?: string; // base64 encrypted buffer (DPAPI)
}

/**
 * Stores the user's AI API Keys (Google Gemini, Anthropic Claude, and OpenAI / Custom Proxy)
 * securely using Electron safeStorage (Windows DPAPI). Never exposes plaintext keys to Renderer or logs.
 */
export class SecretStore {
  private readonly filePath: string;
  private cachedKeys: Record<AiProviderId, string | null> = {
    gemini: null,
    claude: null,
    custom: null,
  };
  private decryptionFailed = false;

  constructor(customDir?: string) {
    const dir = customDir ?? app.getPath('userData');
    this.filePath = path.join(dir, 'secrets.dat');
    this.loadApiKeysFromDisk();
  }

  public isEncryptionAvailable(): boolean {
    try {
      return safeStorage.isEncryptionAvailable();
    } catch {
      return false;
    }
  }

  public didDecryptionFail(): boolean {
    return this.decryptionFailed;
  }

  public hasApiKey(provider: AiProviderId = 'gemini'): boolean {
    const val = this.cachedKeys[provider];
    return Boolean(val && val.trim().length > 0);
  }

  public hasAnyApiKey(): boolean {
    return this.hasApiKey('gemini') || this.hasApiKey('claude') || this.hasApiKey('custom');
  }

  public getApiKey(provider: AiProviderId = 'gemini'): string | null {
    return this.cachedKeys[provider];
  }

  public getMaskedApiKey(provider: AiProviderId = 'gemini'): string {
    const val = this.cachedKeys[provider];
    return val ? maskApiKey(val) : '';
  }

  public setApiKey(
    rawKey: string,
    provider: AiProviderId = 'gemini'
  ): { ok: boolean; error?: string } {
    const trimmed = rawKey.trim();
    if (!trimmed) {
      return { ok: false, error: 'API Key không được để trống.' };
    }

    if (!this.isEncryptionAvailable()) {
      return {
        ok: false,
        error:
          'Windows DPAPI (safeStorage) không khả dụng trên hệ thống này. Không thể lưu API Key an toàn.',
      };
    }

    const previousKey = this.cachedKeys[provider];
    this.cachedKeys[provider] = trimmed;

    try {
      this.persistAllKeys();
      this.decryptionFailed = false;
      return { ok: true };
    } catch (err) {
      this.cachedKeys[provider] = previousKey;
      return {
        ok: false,
        error:
          err instanceof Error
            ? `Không thể mã hoá và lưu API Key: ${err.message}`
            : 'Lỗi không xác định khi lưu API Key.',
      };
    }
  }

  public deleteApiKey(provider: AiProviderId = 'gemini'): void {
    this.cachedKeys[provider] = null;
    this.decryptionFailed = false;

    try {
      if (!this.hasAnyApiKey()) {
        if (fs.existsSync(this.filePath)) {
          fs.unlinkSync(this.filePath);
        }
      } else {
        this.persistAllKeys();
      }
    } catch (err) {
      console.error('[SecretStore] Failed to update secrets file:', err);
    }
  }

  private persistAllKeys(): void {
    const payload: SecretFilePayload = {
      version: 2,
      encrypted: true,
    };

    if (this.cachedKeys.gemini) {
      payload.geminiApiKey = safeStorage.encryptString(this.cachedKeys.gemini).toString('base64');
    }
    if (this.cachedKeys.claude) {
      payload.claudeApiKey = safeStorage.encryptString(this.cachedKeys.claude).toString('base64');
    }
    if (this.cachedKeys.custom) {
      payload.customApiKey = safeStorage.encryptString(this.cachedKeys.custom).toString('base64');
    }

    const dir = path.dirname(this.filePath);
    fs.mkdirSync(dir, { recursive: true });
    const tempPath = `${this.filePath}.tmp`;
    fs.writeFileSync(tempPath, JSON.stringify(payload, null, 2), 'utf8');
    fs.renameSync(tempPath, this.filePath);
  }

  private loadApiKeysFromDisk(): void {
    try {
      if (!fs.existsSync(this.filePath)) {
        return;
      }

      const text = fs.readFileSync(this.filePath, 'utf8');
      const parsed = JSON.parse(text) as Partial<SecretFilePayload>;
      const hasRawGemini = typeof parsed.geminiApiKey === 'string' && parsed.geminiApiKey.length > 0;
      const hasRawClaude = typeof parsed.claudeApiKey === 'string' && parsed.claudeApiKey.length > 0;
      const hasRawCustom = typeof parsed.customApiKey === 'string' && parsed.customApiKey.length > 0;

      if (!hasRawGemini && !hasRawClaude && !hasRawCustom) {
        return;
      }

      if (!parsed.encrypted || !this.isEncryptionAvailable()) {
        this.decryptionFailed = true;
        return;
      }

      if (hasRawGemini && parsed.geminiApiKey) {
        const decrypted = safeStorage
          .decryptString(Buffer.from(parsed.geminiApiKey, 'base64'))
          .trim();
        this.cachedKeys.gemini = decrypted || null;
      }

      if (hasRawClaude && parsed.claudeApiKey) {
        const decrypted = safeStorage
          .decryptString(Buffer.from(parsed.claudeApiKey, 'base64'))
          .trim();
        this.cachedKeys.claude = decrypted || null;
      }

      if (hasRawCustom && parsed.customApiKey) {
        const decrypted = safeStorage
          .decryptString(Buffer.from(parsed.customApiKey, 'base64'))
          .trim();
        this.cachedKeys.custom = decrypted || null;
      }
    } catch {
      this.decryptionFailed = true;
      this.cachedKeys = { gemini: null, claude: null, custom: null };
    }
  }
}
