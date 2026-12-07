import fs from 'node:fs';
import path from 'node:path';
import { TRACKED_GEMINI_QUOTA_MODELS } from '../../shared/constants/defaults';
import type { ModelQuotaEntry, ModelQuotaState, QuotaSnapshot } from '../../shared/types/ai';
import { getNextPacificMidnightEpochMs, getPacificDateKey } from '../../shared/utils/quotaMath';

interface PersistedModelRecord {
  usedToday: number;
  dailyLimit: number;
  exhaustedUntilMs?: number;
  cooldownUntilMs?: number;
  cooldownReason?: string;
}

interface PersistedQuotaFile {
  version: 1;
  pacificDateKey: string;
  models: Record<string, PersistedModelRecord>;
}

const DEFAULT_MODEL_META = new Map(
  TRACKED_GEMINI_QUOTA_MODELS.map((m) => [m.modelId.toLowerCase(), m])
);

export function canonicalizeQuotaModelId(modelId: string): string {
  const lower = modelId.trim().toLowerCase();
  // Google redirects gemini-3.5-flash to gemini-3.6-flash and shares the same daily quota
  if (lower === 'gemini-3.5-flash') {
    return 'gemini-3.6-flash';
  }
  return lower;
}

function defaultLimitForModel(modelId: string): number {
  const canonical = canonicalizeQuotaModelId(modelId);
  const preset = DEFAULT_MODEL_META.get(canonical);
  if (preset) return preset.dailyLimit;
  if (canonical.includes('flash-lite')) return 500;
  if (canonical.includes('flash')) return 20;
  return 25;
}

export class QuotaTracker {
  private readonly filePath: string | null;
  private readonly nowFn: () => number;
  private data: PersistedQuotaFile;

  constructor(
    dataDir?: string,
    private readonly onUpdated?: (snapshot: QuotaSnapshot) => void,
    nowFn: () => number = () => Date.now()
  ) {
    this.nowFn = nowFn;
    this.filePath = dataDir ? path.join(dataDir, 'quota.json') : null;
    this.data = this.loadFromDisk();
    this.ensureCurrentPacificDay();
  }

  private createFreshData(dateKey: string): PersistedQuotaFile {
    const models: Record<string, PersistedModelRecord> = {};
    for (const preset of TRACKED_GEMINI_QUOTA_MODELS) {
      models[preset.modelId] = {
        usedToday: 0,
        dailyLimit: preset.dailyLimit,
      };
    }
    return {
      version: 1,
      pacificDateKey: dateKey,
      models,
    };
  }

  private loadFromDisk(): PersistedQuotaFile {
    const todayKey = getPacificDateKey(this.nowFn());
    const fresh = this.createFreshData(todayKey);
    if (!this.filePath) return fresh;

    try {
      if (!fs.existsSync(this.filePath)) {
        return fresh;
      }
      const raw = JSON.parse(fs.readFileSync(this.filePath, 'utf8')) as Partial<PersistedQuotaFile>;
      if (!raw || typeof raw !== 'object') return fresh;

      const storedDateKey =
        typeof raw.pacificDateKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.pacificDateKey)
          ? raw.pacificDateKey
          : todayKey;

      const mergedModels: Record<string, PersistedModelRecord> = { ...fresh.models };
      if (raw.models && typeof raw.models === 'object') {
        for (const [k, v] of Object.entries(raw.models)) {
          if (!v || typeof v !== 'object') continue;
          const id = canonicalizeQuotaModelId(k);
          const rec = v as Partial<PersistedModelRecord>;
          const defaultLim = defaultLimitForModel(id);
          mergedModels[id] = {
            usedToday:
              typeof rec.usedToday === 'number' && Number.isFinite(rec.usedToday)
                ? Math.max(0, Math.round(rec.usedToday))
                : 0,
            dailyLimit:
              typeof rec.dailyLimit === 'number' && Number.isFinite(rec.dailyLimit)
                ? Math.max(1, Math.round(rec.dailyLimit))
                : defaultLim,
            exhaustedUntilMs:
              typeof rec.exhaustedUntilMs === 'number' && Number.isFinite(rec.exhaustedUntilMs)
                ? rec.exhaustedUntilMs
                : undefined,
            cooldownUntilMs:
              typeof rec.cooldownUntilMs === 'number' && Number.isFinite(rec.cooldownUntilMs)
                ? rec.cooldownUntilMs
                : undefined,
            cooldownReason:
              typeof rec.cooldownReason === 'string' ? rec.cooldownReason : undefined,
          };
        }
      }

      return {
        version: 1,
        pacificDateKey: storedDateKey,
        models: mergedModels,
      };
    } catch (err) {
      console.error('[QuotaTracker] Failed to load quota.json, starting fresh:', err);
      return fresh;
    }
  }

  private saveToDisk(): void {
    if (!this.filePath) return;
    try {
      const dir = path.dirname(this.filePath);
      fs.mkdirSync(dir, { recursive: true });
      const tempPath = `${this.filePath}.tmp`;
      fs.writeFileSync(tempPath, JSON.stringify(this.data, null, 2), 'utf8');
      fs.renameSync(tempPath, this.filePath);
    } catch (err) {
      console.error('[QuotaTracker] Failed to persist quota.json:', err);
    }
  }

  /**
   * Checks if America/Los_Angeles has crossed 00:00 since the last saved dateKey.
   * If so, automatically resets all daily usage counts and daily locks while preserving user-tuned limits.
   */
  public ensureCurrentPacificDay(): boolean {
    const now = this.nowFn();
    const todayKey = getPacificDateKey(now);
    let mutated = false;

    if (this.data.pacificDateKey !== todayKey) {
      this.data.pacificDateKey = todayKey;
      for (const id of Object.keys(this.data.models)) {
        const prev = this.data.models[id];
        this.data.models[id] = {
          usedToday: 0,
          dailyLimit: prev.dailyLimit,
        };
      }
      // Ensure all default tracked models exist
      for (const preset of TRACKED_GEMINI_QUOTA_MODELS) {
        if (!this.data.models[preset.modelId]) {
          this.data.models[preset.modelId] = {
            usedToday: 0,
            dailyLimit: preset.dailyLimit,
          };
        }
      }
      mutated = true;
    }

    // Clear expired temporary cooldowns or expired daily locks
    for (const rec of Object.values(this.data.models)) {
      if (rec.cooldownUntilMs && now >= rec.cooldownUntilMs) {
        rec.cooldownUntilMs = undefined;
        rec.cooldownReason = undefined;
        mutated = true;
      }
      if (rec.exhaustedUntilMs && now >= rec.exhaustedUntilMs) {
        rec.exhaustedUntilMs = undefined;
        mutated = true;
      }
    }

    if (mutated) {
      this.saveToDisk();
    }
    return mutated;
  }

  private ensureRecord(modelId: string): PersistedModelRecord {
    const id = canonicalizeQuotaModelId(modelId);
    if (!this.data.models[id]) {
      this.data.models[id] = {
        usedToday: 0,
        dailyLimit: defaultLimitForModel(id),
      };
    }
    return this.data.models[id];
  }

  public getModelState(modelId: string): ModelQuotaState {
    this.ensureCurrentPacificDay();
    const rec = this.ensureRecord(modelId);
    const now = this.nowFn();

    if ((rec.exhaustedUntilMs && now < rec.exhaustedUntilMs) || rec.usedToday >= rec.dailyLimit) {
      return 'exhausted';
    }
    if (rec.cooldownUntilMs && now < rec.cooldownUntilMs) {
      return 'cooldown';
    }
    return 'ready';
  }

  public isModelAvailable(modelId: string): boolean {
    return this.getModelState(modelId) === 'ready';
  }

  public getModelUsage(modelId: string): { used: number; limit: number } {
    this.ensureCurrentPacificDay();
    const rec = this.ensureRecord(modelId);
    return { used: rec.usedToday, limit: rec.dailyLimit };
  }

  public recordSuccess(modelId: string): QuotaSnapshot {
    this.ensureCurrentPacificDay();
    const rec = this.ensureRecord(modelId);
    rec.usedToday += 1;
    rec.cooldownUntilMs = undefined;
    rec.cooldownReason = undefined;
    if (rec.usedToday >= rec.dailyLimit) {
      rec.exhaustedUntilMs = getNextPacificMidnightEpochMs(this.nowFn());
    }
    this.saveToDisk();
    const snap = this.getSnapshot();
    this.onUpdated?.(snap);
    return snap;
  }

  public markDailyExhausted(modelId: string): QuotaSnapshot {
    this.ensureCurrentPacificDay();
    const rec = this.ensureRecord(modelId);
    rec.usedToday = Math.max(rec.usedToday, rec.dailyLimit);
    rec.exhaustedUntilMs = getNextPacificMidnightEpochMs(this.nowFn());
    rec.cooldownUntilMs = undefined;
    rec.cooldownReason = undefined;
    this.saveToDisk();
    const snap = this.getSnapshot();
    this.onUpdated?.(snap);
    return snap;
  }

  public markTemporaryCooldown(
    modelId: string,
    durationMs: number,
    reason = 'Tạm nghỉ ngắn (RPM / 503)'
  ): QuotaSnapshot {
    this.ensureCurrentPacificDay();
    const rec = this.ensureRecord(modelId);
    rec.cooldownUntilMs = this.nowFn() + Math.max(5_000, durationMs);
    rec.cooldownReason = reason;
    this.saveToDisk();
    const snap = this.getSnapshot();
    this.onUpdated?.(snap);
    return snap;
  }

  public updateModelQuota(
    modelId: string,
    patch: { usedToday?: number; dailyLimit?: number; clearLock?: boolean }
  ): QuotaSnapshot {
    this.ensureCurrentPacificDay();
    const rec = this.ensureRecord(modelId);
    const now = this.nowFn();

    if (typeof patch.dailyLimit === 'number' && Number.isFinite(patch.dailyLimit)) {
      rec.dailyLimit = Math.max(1, Math.min(100_000, Math.round(patch.dailyLimit)));
    }
    if (typeof patch.usedToday === 'number' && Number.isFinite(patch.usedToday)) {
      rec.usedToday = Math.max(0, Math.min(100_000, Math.round(patch.usedToday)));
    }
    if (patch.clearLock) {
      rec.exhaustedUntilMs = undefined;
      rec.cooldownUntilMs = undefined;
      rec.cooldownReason = undefined;
      if (rec.usedToday >= rec.dailyLimit) {
        rec.usedToday = Math.max(0, rec.dailyLimit - 1);
      }
    } else if (rec.usedToday >= rec.dailyLimit) {
      rec.exhaustedUntilMs = getNextPacificMidnightEpochMs(now);
    } else if (rec.usedToday < rec.dailyLimit) {
      rec.exhaustedUntilMs = undefined;
    }

    this.saveToDisk();
    const snap = this.getSnapshot();
    this.onUpdated?.(snap);
    return snap;
  }

  public resetAll(): QuotaSnapshot {
    const now = this.nowFn();
    this.data = this.createFreshData(getPacificDateKey(now));
    this.saveToDisk();
    const snap = this.getSnapshot();
    this.onUpdated?.(snap);
    return snap;
  }

  public getSnapshot(): QuotaSnapshot {
    this.ensureCurrentPacificDay();
    const now = this.nowFn();
    const nextResetAtMs = getNextPacificMidnightEpochMs(now);

    const orderedIds = TRACKED_GEMINI_QUOTA_MODELS.map((m) => m.modelId);
    const models: ModelQuotaEntry[] = orderedIds.map((modelId) => {
      const preset = DEFAULT_MODEL_META.get(modelId)!;
      const rec = this.ensureRecord(modelId);
      const state = this.getModelState(modelId);
      return {
        modelId,
        label: preset.label,
        tier: preset.tier,
        usedToday: rec.usedToday,
        dailyLimit: rec.dailyLimit,
        state,
        cooldownUntilMs: state === 'cooldown' ? rec.cooldownUntilMs : undefined,
        cooldownReason: state === 'cooldown' ? rec.cooldownReason : undefined,
        exhaustedUntilMs: state === 'exhausted' ? rec.exhaustedUntilMs ?? nextResetAtMs : undefined,
      };
    });

    return {
      pacificDateKey: this.data.pacificDateKey,
      nextResetAtMs,
      models,
    };
  }
}
