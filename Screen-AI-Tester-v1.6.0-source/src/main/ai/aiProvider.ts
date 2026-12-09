import type {
  AiAnalysisMode,
  AiAnalysisResponse,
  AiErrorInfo,
  FetchModelsResult,
  TestConnectionResult,
} from '../../shared/types/ai';
import { redactSensitiveText } from '../../shared/utils/aiValidation';

export interface AnalyzeImageInput {
  apiKey: string;
  model: string;
  baseUrl?: string;
  analysisMode?: AiAnalysisMode;
  imageBase64: string;
  mimeType: string;
  timeoutMs: number;
  signal: AbortSignal;
}

export type AnalyzeImageOutcome =
  | { ok: true; data: AiAnalysisResponse }
  | { ok: false; error: AiErrorInfo };

export interface IAIProvider {
  readonly id: string;
  analyzeImage(input: AnalyzeImageInput): Promise<AnalyzeImageOutcome>;
  testConnection(
    apiKey: string,
    model: string,
    timeoutMs?: number,
    baseUrl?: string
  ): Promise<TestConnectionResult>;
  listModels(apiKey: string, baseUrl?: string): Promise<FetchModelsResult>;
}

function extractReadableErrorMessage(rawMsg: string): { text: string; embeddedCode?: number } {
  const trimmed = rawMsg.trim();
  // Unwrap Google API JSON error payloads like {"error":{"code":503,"message":"...","status":"UNAVAILABLE"}}
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    try {
      const parsed = JSON.parse(trimmed) as {
        error?: { code?: number; message?: string; status?: string };
        message?: string;
      };
      if (parsed.error && typeof parsed.error.message === 'string') {
        return {
          text: parsed.error.message,
          embeddedCode: typeof parsed.error.code === 'number' ? parsed.error.code : undefined,
        };
      }
      if (typeof parsed.message === 'string') {
        return { text: parsed.message };
      }
    } catch {
      // Keep original string
    }
  }
  return { text: trimmed };
}

export function classifyAiError(
  err: unknown,
  timedOut = false,
  providerLabel = 'Google Gemini'
): AiErrorInfo {
  if (timedOut) {
    return {
      code: 'TIMEOUT',
      message: `Quá thời gian chờ phản hồi từ ${providerLabel}. Vui lòng kiểm tra mạng và thử lại.`,
      retryable: true,
    };
  }

  const rawMsg = redactSensitiveText(
    err instanceof Error ? err.message : typeof err === 'string' ? err : JSON.stringify(err ?? '')
  );
  const extracted = extractReadableErrorMessage(rawMsg);
  const cleanMsg = redactSensitiveText(extracted.text);
  const lower = `${rawMsg} ${cleanMsg}`.toLowerCase();

  // Extract HTTP status if exposed by SDK ApiError or embedded JSON error
  const status =
    typeof err === 'object' &&
    err !== null &&
    'status' in err &&
    typeof (err as { status: unknown }).status === 'number'
      ? (err as { status: number }).status
      : extracted.embeddedCode;

  if (
    (err instanceof Error && err.name === 'AbortError') ||
    lower.includes('aborted') ||
    lower.includes('cancelled')
  ) {
    return {
      code: 'CANCELLED',
      message: 'Yêu cầu phân tích AI đã được huỷ.',
      retryable: false,
    };
  }

  // Some API proxies return HTTP 403 when a specific model is not in the user's plan/group
  if (
    status === 403 &&
    (lower.includes('model') ||
      lower.includes('group') ||
      lower.includes('channel') ||
      lower.includes('not available') ||
      lower.includes('not allowed'))
  ) {
    return {
      code: 'MODEL_UNAVAILABLE',
      message: `Mô hình đã chọn không nằm trong gói của API Key này. Hãy chọn mô hình khác trong danh sách.${
        cleanMsg ? ` (${cleanMsg.slice(0, 180)})` : ''
      }`,
      retryable: false,
    };
  }

  if (
    status === 401 ||
    status === 403 ||
    lower.includes('api key not valid') ||
    lower.includes('api_key_invalid') ||
    lower.includes('invalid x-api-key') ||
    lower.includes('authentication_error') ||
    lower.includes('permission_denied') ||
    lower.includes('unauthenticated')
  ) {
    return {
      code: 'INVALID_API_KEY',
      message: `${providerLabel} API Key không hợp lệ hoặc không có quyền truy cập (HTTP ${
        status ?? '401'
      }).${cleanMsg ? ` Chi tiết: ${cleanMsg.slice(0, 180)}` : ' Vui lòng kiểm tra lại trong Cấu hình AI.'}`,
      retryable: false,
    };
  }

  if (
    status === 429 ||
    lower.includes('resource_exhausted') ||
    lower.includes('quota') ||
    lower.includes('credit balance') ||
    lower.includes('rate_limit_error') ||
    lower.includes('rate limit') ||
    lower.includes('too many requests')
  ) {
    const mentionsDaily =
      lower.includes('per day') ||
      lower.includes('per_day') ||
      lower.includes('perday') ||
      lower.includes('rpd') ||
      lower.includes('daily') ||
      lower.includes('free_tier_requests') ||
      lower.includes('limit: 0') ||
      lower.includes('credit balance') ||
      lower.includes('billing');
    const mentionsMinute =
      lower.includes('per minute') ||
      lower.includes('per_minute') ||
      lower.includes('perminute') ||
      lower.includes('rpm') ||
      lower.includes('tpm') ||
      lower.includes('rate_limit') ||
      lower.includes('rate limit') ||
      lower.includes('too many requests');

    // Distinguish Daily Exhausted (RPD -> QUOTA_EXCEEDED) vs Minute Burst (RPM -> RATE_LIMIT)
    const isDailyQuota = mentionsDaily || (!mentionsMinute && lower.includes('quota'));
    return {
      code: isDailyQuota ? 'QUOTA_EXCEEDED' : 'RATE_LIMIT',
      message: isDailyQuota
        ? `Mô hình đã hết hạn mức ngày (RPD / Quota) của ${providerLabel}. App sẽ khoá model này tới mốc reset 00:00 (America/Los_Angeles).`
        : `Đang chạm giới hạn phút (RPM) của ${providerLabel}. Đang tạm nghỉ ngắn và chuyển sang mô hình dự phòng.`,
      retryable: true,
    };
  }

  if (
    (typeof status === 'number' && status >= 500 && status <= 599) ||
    lower.includes('high demand') ||
    lower.includes('overloaded') ||
    lower.includes('service unavailable') ||
    lower.includes('internal error') ||
    lower.includes('bad gateway') ||
    lower.includes('gateway timeout') ||
    lower.includes('"status":"unavailable"')
  ) {
    return {
      code: 'SERVICE_OVERLOADED',
      message: `Máy chủ ${providerLabel} đang quá tải hoặc gặp lỗi tạm thời (${
        status ?? '503'
      }). Đang chuyển sang mô hình dự phòng.`,
      retryable: true,
    };
  }

  if (
    status === 404 ||
    lower.includes('not found') ||
    lower.includes('not_found_error') ||
    lower.includes('is not found for api version') ||
    lower.includes('model_not_found')
  ) {
    return {
      code: 'MODEL_UNAVAILABLE',
      message: `Mô hình AI đã chọn hiện không khả dụng với API Key này. Hãy bấm "Tải danh sách mô hình" để chọn mô hình đang hoạt động.${
        cleanMsg ? ` (${cleanMsg.slice(0, 140)})` : ''
      }`,
      retryable: false,
    };
  }

  if (
    lower.includes('fetch failed') ||
    lower.includes('enotfound') ||
    lower.includes('econnrefused') ||
    lower.includes('etimedout') ||
    lower.includes('econnreset') ||
    lower.includes('network') ||
    lower.includes('offline')
  ) {
    return {
      code: 'NETWORK_ERROR',
      message: `Không thể kết nối tới máy chủ ${providerLabel}. Vui lòng kiểm tra kết nối Internet.`,
      retryable: true,
    };
  }

  return {
    code: 'UNKNOWN_ERROR',
    message: cleanMsg
      ? `Lỗi từ ${providerLabel} API: ${cleanMsg.slice(0, 220)}`
      : `Đã xảy ra lỗi không xác định khi gọi ${providerLabel} API.`,
    retryable: true,
  };
}
