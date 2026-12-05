import { app, safeStorage } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { maskApiKey } from '../../shared/utils/aiValidation';

interface SecretFilePayload {
  version: 1;
  encrypted: boolean;
  geminiApiKey: string; // base64 encrypted buffer (DPAPI)
}

/**
 * Stores the user's Gemini API Key securely using Electron safeStorage (Windows DPAPI).
 * Never exposes the plaintext key to Renderer Process or logs.
 */
export class SecretStore {
  private readonly filePath: string;
  private cachedKey: string | null = null;
  private decryptionFailed = false;

  constructor(customDir?: string) {
    const dir = customDir ?? app.getPath('userData');
    this.filePath = path.join(dir, 'secrets.dat');
    this.cachedKey = this.loadApiKeyFromDisk();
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

  public hasApiKey(): boolean {
    return Boolean(this.cachedKey && this.cachedKey.trim().length > 0);
  }

  public getApiKey(): string | null {
    return this.cachedKey;
  }

  public getMaskedApiKey(): string {
    return this.cachedKey ? maskApiKey(this.cachedKey) : '';
  }

  public setApiKey(rawKey: string): { ok: boolean; error?: string } {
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

    try {
      const encryptedBuf = safeStorage.encryptString(trimmed);
      const payload: SecretFilePayload = {
        version: 1,
        encrypted: true,
        geminiApiKey: encryptedBuf.toString('base64'),
      };

      const dir = path.dirname(this.filePath);
      fs.mkdirSync(dir, { recursive: true });
      const tempPath = `${this.filePath}.tmp`;
      fs.writeFileSync(tempPath, JSON.stringify(payload, null, 2), 'utf8');
      fs.renameSync(tempPath, this.filePath);

      this.cachedKey = trimmed;
      this.decryptionFailed = false;
      return { ok: true };
    } catch (err) {
      return {
        ok: false,
        error:
          err instanceof Error
            ? `Không thể mã hoá và lưu API Key: ${err.message}`
            : 'Lỗi không xác định khi lưu API Key.',
      };
    }
  }

  public deleteApiKey(): void {
    this.cachedKey = null;
    this.decryptionFailed = false;
    try {
      if (fs.existsSync(this.filePath)) {
        fs.unlinkSync(this.filePath);
      }
    } catch (err) {
      console.error('[SecretStore] Failed to remove secrets file:', err);
    }
  }

  private loadApiKeyFromDisk(): string | null {
    try {
      if (!fs.existsSync(this.filePath)) {
        return null;
      }

      const text = fs.readFileSync(this.filePath, 'utf8');
      const parsed = JSON.parse(text) as Partial<SecretFilePayload>;
      if (!parsed.geminiApiKey || typeof parsed.geminiApiKey !== 'string') {
        return null;
      }

      if (!parsed.encrypted || !this.isEncryptionAvailable()) {
        this.decryptionFailed = true;
        return null;
      }

      const encryptedBuf = Buffer.from(parsed.geminiApiKey, 'base64');
      const decrypted = safeStorage.decryptString(encryptedBuf).trim();
      return decrypted || null;
    } catch {
      // Expected if a Portable folder was moved to a different Windows machine/user (DPAPI bound to user)
      this.decryptionFailed = true;
      return null;
    }
  }
}
