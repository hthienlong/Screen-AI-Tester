import type { ApiConnectionStatus } from './app';
import type { CaptureMode } from './capture';

export type AiProviderId = 'gemini';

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
  timeoutMs: number;
}

export interface AiConfigStatus {
  settings: AiSettings;
  hasApiKey: boolean;
  maskedApiKey: string;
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
  model?: string;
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
