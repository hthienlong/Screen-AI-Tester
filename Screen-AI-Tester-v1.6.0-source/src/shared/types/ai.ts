import type { ApiConnectionStatus } from './app';
import type { CaptureMode } from './capture';

export type AiProviderId = 'gemini' | 'claude' | 'custom';

export type AiAnalysisMode = 'fast' | 'deep';

export interface ProviderModeModels {
  fast: string;
  deep: string;
}

export type ModelQuotaState = 'ready' | 'cooldown' | 'exhausted';

export interface ModelQuotaEntry {
  modelId: string;
  label: string;
  tier: 'deep' | 'fast';
  usedToday: number;
  dailyLimit: number;
  state: ModelQuotaState;
  cooldownUntilMs?: number;
  cooldownReason?: string;
  exhaustedUntilMs?: number;
}

export interface QuotaSnapshot {
  pacificDateKey: string;
  nextResetAtMs: number;
  models: ModelQuotaEntry[];
}

export type QuestionType =
  | 'multiple_choice'
  | 'true_false'
  | 'fill_in_blank'
  | 'short_answer'
  | 'numerical'
  | 'programming'
  | 'unknown';

export interface AiAnalysisResponse {
  success: boolean;
  question_type: QuestionType;
  question: string;
  answer: string;
  answer_content: string;
  explanation: string;
  confidence: number;
}

export type AiErrorCode =
  | 'NO_API_KEY'
  | 'INVALID_API_KEY'
  | 'QUOTA_EXCEEDED'
  | 'RATE_LIMIT'
  | 'MODEL_UNAVAILABLE'
  | 'SERVICE_OVERLOADED'
  | 'TIMEOUT'
  | 'NETWORK_ERROR'
  | 'INVALID_JSON'
  | 'CANCELLED'
  | 'UNKNOWN_ERROR';

export interface AiErrorInfo {
  code: AiErrorCode;
  message: string;
  retryable: boolean;
}

export interface AiSettings {
  provider: AiProviderId;
  model: string;
  fastModel?: string;
  deepModel?: string;
  providerModels?: Partial<Record<AiProviderId, string>>;
  providerModeModels?: Partial<Record<AiProviderId, ProviderModeModels>>;
  customBaseUrl?: string;
  claudeBaseUrl?: string;
  cachedModels?: Partial<Record<AiProviderId, GeminiModelOption[]>>;
  timeoutMs: number;
  autoModelFallback: boolean;
  regionAnalysisMode?: AiAnalysisMode;
}

export interface ProviderKeySummary {
  hasApiKey: boolean;
  maskedApiKey: string;
}

export interface AiConfigStatus {
  settings: AiSettings;
  hasApiKey: boolean;
  maskedApiKey: string;
  providerKeyStatus: Record<AiProviderId, ProviderKeySummary>;
  encryptionAvailable: boolean;
  connectionStatus: ApiConnectionStatus;
  lastConnectionError?: string;
  lastCheckedAt?: number;
  availableModels: GeminiModelOption[];
}

export interface FetchModelsResult {
  ok: boolean;
  models: GeminiModelOption[];
  recommendedModel?: string;
  error?: string;
}

export interface TestConnectionResult {
  ok: boolean;
  model: string;
  latencyMs: number;
  message: string;
  errorCode?: AiErrorCode;
}

export type RequestLifecycleState =
  | 'idle'
  | 'capturing'
  | 'processing'
  | 'success'
  | 'error'
  | 'cancelled';

export interface AiRequestSnapshot {
  requestId: number;
  state: RequestLifecycleState;
  stageText: string;
  captureMode?: CaptureMode;
  analysisMode?: AiAnalysisMode;
  model?: string;
  fallbackNotice?: string;
  quotaSummary?: { used: number; limit: number };
  result?: AiAnalysisResponse;
  error?: AiErrorInfo;
  canRetry: boolean;
  startedAt?: number;
  completedAt?: number;
  durationMs?: number;
}

export interface GeminiModelOption {
  id: string;
  label: string;
  description: string;
}
