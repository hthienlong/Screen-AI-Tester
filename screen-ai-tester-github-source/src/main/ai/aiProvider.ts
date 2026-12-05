import type {
  AiAnalysisResponse,
  AiErrorInfo,
  FetchModelsResult,
  TestConnectionResult,
} from '../../shared/types/ai';
import { redactSensitiveText } from '../../shared/utils/aiValidation';

export interface AnalyzeImageInput {
  apiKey: string;
  model: string;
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
    timeoutMs?: number
  ): Promise<TestConnectionResult>;
  listModels(apiKey: string): Promise<FetchModelsResult>;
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

export function classifyAiError(err: unknown, timedOut = false): AiErrorInfo {
  if (timedOut) {
    return {
      code: 'TIMEOUT',
      message: 'Quá thời gian chờ phản hồi từ Gemini AI. Vui lòng kiểm tra mạng và thử lại.',
      retryable: true,
    };
  }

  const rawMsg = redactSensitiveText(
    err instanceof Error ? err.message : typeof err === 'string' ? err : JSON.stringify(err ?? '')
  );
  const extracted = extractReadableErrorMessage(rawMsg);
  const cleanMsg = redactSensitiveText(extracted.text);
  const lower = `${rawMsg} ${cleanMsg}`.toLowerCase();

  // Extract HTTP status if exposed by @google/genai ApiError or embedded JSON error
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

  if (
    status === 401 ||
    status === 403 ||
    lower.includes('api key not valid') ||
    lower.includes('api_key_invalid') ||
    lower.includes('permission_denied') ||
    lower.includes('unauthenticated')
  ) {
    return {
      code: 'INVALID_API_KEY',
      message:
        'Gemini API Key không hợp lệ hoặc không có quyền truy cập. Vui lòng kiểm tra lại trong Cấu hình AI.',
      retryable: false,
    };
  }

  if (
    status === 429 ||
    lower.includes('resource_exhausted') ||
    lower.includes('quota') ||
    lower.includes('rate limit') ||
    lower.includes('too many requests')
  ) {
    const isQuota = lower.includes('quota') || lower.includes('billing');
    return {
      code: isQuota ? 'QUOTA_EXCEEDED' : 'RATE_LIMIT',
      message: isQuota
        ? 'API Key đã vượt quá hạn mức sử dụng (Quota Exceeded) của Google Gemini. Vui lòng đợi hoặc đổi sang mô hình khác.'
        : 'Gửi yêu cầu quá nhanh (Rate Limit). Vui lòng đợi vài giây rồi thử lại.',
      retryable: true,
    };
  }

  if (
    status === 503 ||
    status === 500 ||
    lower.includes('high demand') ||
    lower.includes('overloaded') ||
    lower.includes('service unavailable') ||
    lower.includes('"status":"unavailable"')
  ) {
    return {
      code: 'SERVICE_OVERLOADED',
      message:
        'Máy chủ Google Gemini cho mô hình này đang quá tải tạm thời (503). Hãy bấm "Thử lại" sau vài giây hoặc đổi sang mô hình Flash khác.',
      retryable: true,
    };
  }

  if (
    status === 404 ||
    lower.includes('not found') ||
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
      message: 'Không thể kết nối tới máy chủ Google Gemini. Vui lòng kiểm tra kết nối Internet.',
      retryable: true,
    };
  }

  return {
    code: 'UNKNOWN_ERROR',
    message: cleanMsg
      ? `Lỗi từ Gemini API: ${cleanMsg.slice(0, 220)}`
      : 'Đã xảy ra lỗi không xác định khi gọi Gemini API.',
    retryable: true,
  };
}
