import { DEFAULT_CUSTOM_BASE_URL } from '../../shared/constants/defaults';
import type {
  FetchModelsResult,
  GeminiModelOption,
  TestConnectionResult,
} from '../../shared/types/ai';
import { parseAndValidateAiResponse } from '../../shared/utils/aiValidation';
import {
  classifyAiError,
  type AnalyzeImageInput,
  type AnalyzeImageOutcome,
  type IAIProvider,
} from './aiProvider';
import {
  SYSTEM_INSTRUCTION,
  USER_ANALYSIS_PROMPT,
  USER_ANALYSIS_PROMPT_FAST,
} from './promptBuilder';

const JSON_CONTRACT_REMINDER = `

CRITICAL OUTPUT FORMAT: Return ONLY a single raw JSON object (no markdown fences, no extra prose) with these exact keys in this exact order:
{
  "success": true,
  "question_type": "multiple_choice" | "true_false" | "fill_in_blank" | "short_answer" | "numerical" | "programming" | "unknown",
  "question": "string",
  "explanation": "string (step-by-step verification written FIRST)",
  "answer": "string (ultra-concise final answer)",
  "answer_content": "string",
  "confidence": 0.95
}`;

interface OpenAiChatResponse {
  choices?: Array<{
    message?: {
      content?: string | Array<{ type?: string; text?: string }>;
    };
  }>;
  error?: {
    message?: string;
    type?: string;
    code?: string | number;
  };
}

interface OpenAiModelsResponse {
  data?: Array<{
    id?: string;
    owned_by?: string;
  }>;
}

/**
 * Normalizes user-entered Base URLs from OpenAI / OpenRouter / API Proxy sellers:
 * - "https://api.example.com" -> "https://api.example.com/v1"
 * - "https://api.example.com/v1/" -> "https://api.example.com/v1"
 * - "https://api.example.com/v1/chat/completions" -> "https://api.example.com/v1"
 * - "https://openrouter.ai/api/v1" -> "https://openrouter.ai/api/v1"
 */
export function normalizeOpenAiBaseUrl(raw?: string): string {
  const trimmed = (raw ?? '').trim().replace(/\/+$/, '');
  if (!trimmed) return DEFAULT_CUSTOM_BASE_URL;

  const withoutEndpoint = trimmed
    .replace(/\/chat\/completions$/i, '')
    .replace(/\/models$/i, '')
    .replace(/\/+$/, '');

  try {
    const parsed = new URL(withoutEndpoint);
    const pathname = parsed.pathname.replace(/\/+$/, '');
    if (!pathname) {
      return `${parsed.origin}/v1`;
    }
    return `${parsed.origin}${pathname}`;
  } catch {
    return withoutEndpoint;
  }
}

function createHttpError(status: number, bodyText: string): Error & { status: number } {
  const err = new Error(bodyText || `HTTP ${status}`) as Error & { status: number };
  err.status = status;
  return err;
}

function extractChatText(parsed: OpenAiChatResponse): string {
  const content = parsed.choices?.[0]?.message?.content;
  if (typeof content === 'string') {
    return content.trim();
  }
  if (Array.isArray(content)) {
    return content
      .filter((part) => typeof part?.text === 'string')
      .map((part) => (part.text as string).trim())
      .join('\n')
      .trim();
  }
  return '';
}

export class OpenAiCompatibleProvider implements IAIProvider {
  public readonly id = 'custom';

  public async analyzeImage(input: AnalyzeImageInput): Promise<AnalyzeImageOutcome> {
    const trimmedKey = input.apiKey.trim();
    if (!trimmedKey) {
      return {
        ok: false,
        error: {
          code: 'NO_API_KEY',
          message:
            'Chưa cấu hình API Key cho OpenAI / API Trung gian. Hãy nhập API Key trong mục Cấu hình AI.',
          retryable: false,
        },
      };
    }

    if (!input.imageBase64 || input.imageBase64.length < 32) {
      return {
        ok: false,
        error: {
          code: 'UNKNOWN_ERROR',
          message: 'Dữ liệu ảnh chụp không hợp lệ hoặc rỗng.',
          retryable: false,
        },
      };
    }

    if (input.signal.aborted) {
      return {
        ok: false,
        error: {
          code: 'CANCELLED',
          message: 'Yêu cầu phân tích AI đã được huỷ.',
          retryable: false,
        },
      };
    }

    const baseUrl = normalizeOpenAiBaseUrl(input.baseUrl);
    const endpoint = `${baseUrl}/chat/completions`;
    const mimeType = input.mimeType?.trim() || 'image/jpeg';

    const internalAbort = new AbortController();
    let timedOut = false;

    const onExternalAbort = () => {
      internalAbort.abort();
    };
    input.signal.addEventListener('abort', onExternalAbort, { once: true });

    const effectiveTimeoutMs =
      input.timeoutMs > 0 ? input.timeoutMs : input.analysisMode === 'fast' ? 20_000 : 45_000;
    const timeoutHandle = setTimeout(() => {
      timedOut = true;
      internalAbort.abort();
    }, effectiveTimeoutMs);

    const sendRequest = async (useJsonResponseFormat: boolean) => {
      const isFast = input.analysisMode === 'fast';
      const payload: Record<string, unknown> = {
        model: input.model.trim(),
        temperature: 0.1,
        max_tokens: isFast ? 768 : 2048,
        messages: [
          {
            role: 'system',
            content: `${SYSTEM_INSTRUCTION}${JSON_CONTRACT_REMINDER}`,
          },
          {
            role: 'user',
            content: [
              {
                type: 'text',
                text: isFast ? USER_ANALYSIS_PROMPT_FAST : USER_ANALYSIS_PROMPT,
              },
              {
                type: 'image_url',
                image_url: {
                  url: `data:${mimeType};base64,${input.imageBase64}`,
                },
              },
            ],
          },
        ],
      };

      if (useJsonResponseFormat) {
        payload.response_format = { type: 'json_object' };
      }

      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          Accept: 'application/json',
          'User-Agent': 'Screen-AI-Tester/1.3',
          Authorization: `Bearer ${trimmedKey}`,
        },
        body: JSON.stringify(payload),
        signal: internalAbort.signal,
      });

      const bodyText = await response.text();
      return { response, bodyText };
    };

    try {
      let { response, bodyText } = await sendRequest(true);

      // Some proxy / Claude-via-OpenAI endpoints reject response_format: json_object with HTTP 400 -> retry once without it
      if (
        !response.ok &&
        response.status === 400 &&
        /response_format|json_object|unsupported/i.test(bodyText)
      ) {
        ({ response, bodyText } = await sendRequest(false));
      }

      if (!response.ok) {
        throw createHttpError(response.status, bodyText);
      }

      const parsed = JSON.parse(bodyText) as OpenAiChatResponse;
      const rawText = extractChatText(parsed);
      const validated = parseAndValidateAiResponse(rawText);
      if (!validated.ok) {
        return {
          ok: false,
          error: {
            code: 'INVALID_JSON',
            message: validated.error,
            retryable: true,
          },
        };
      }

      return {
        ok: true,
        data: validated.data,
      };
    } catch (err) {
      return {
        ok: false,
        error: classifyAiError(err, timedOut, 'OpenAI / API Proxy'),
      };
    } finally {
      if (timeoutHandle) {
        clearTimeout(timeoutHandle);
      }
      input.signal.removeEventListener('abort', onExternalAbort);
    }
  }

  public async testConnection(
    apiKey: string,
    model: string,
    timeoutMs = 20_000,
    baseUrlRaw?: string
  ): Promise<TestConnectionResult> {
    const started = Date.now();
    const trimmedKey = apiKey.trim();
    const trimmedModel = model.trim();

    if (!trimmedKey) {
      return {
        ok: false,
        model: trimmedModel,
        latencyMs: 0,
        message: 'Vui lòng nhập API Key trước khi kiểm tra kết nối.',
        errorCode: 'NO_API_KEY',
      };
    }

    const baseUrl = normalizeOpenAiBaseUrl(baseUrlRaw);
    const abortController = new AbortController();
    let timedOut = false;
    const effectiveTimeoutMs = timeoutMs > 0 ? timeoutMs : 20_000;
    const timer = setTimeout(() => {
      timedOut = true;
      abortController.abort();
    }, effectiveTimeoutMs);

    try {
      const response = await fetch(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          Accept: 'application/json',
          'User-Agent': 'Screen-AI-Tester/1.3',
          Authorization: `Bearer ${trimmedKey}`,
        },
        body: JSON.stringify({
          model: trimmedModel,
          max_tokens: 16,
          temperature: 0,
          messages: [{ role: 'user', content: 'Reply with a single word: OK' }],
        }),
        signal: abortController.signal,
      });

      const bodyText = await response.text();
      if (!response.ok) {
        throw createHttpError(response.status, bodyText);
      }

      const parsed = JSON.parse(bodyText) as OpenAiChatResponse;
      const replyText = extractChatText(parsed);
      const latencyMs = Math.max(1, Date.now() - started);

      return {
        ok: true,
        model: trimmedModel,
        latencyMs,
        message: `Kết nối thành công tới ${trimmedModel} (${latencyMs} ms)${
          replyText ? ` · Phản hồi: "${replyText.slice(0, 20)}"` : ''
        }`,
      };
    } catch (err) {
      const classified = classifyAiError(err, timedOut, 'OpenAI / API Proxy');
      return {
        ok: false,
        model: trimmedModel,
        latencyMs: Math.max(1, Date.now() - started),
        message: classified.message,
        errorCode: classified.code,
      };
    } finally {
      clearTimeout(timer);
    }
  }

  public async listModels(apiKey: string, baseUrlRaw?: string): Promise<FetchModelsResult> {
    const trimmedKey = apiKey.trim();
    if (!trimmedKey) {
      return {
        ok: false,
        models: [],
        error: 'Vui lòng nhập API Key trước khi tải danh sách mô hình.',
      };
    }

    const baseUrl = normalizeOpenAiBaseUrl(baseUrlRaw);
    const abortController = new AbortController();
    const timer = setTimeout(() => abortController.abort(), 15_000);

    try {
      const response = await fetch(`${baseUrl}/models`, {
        headers: {
          Accept: 'application/json',
          'User-Agent': 'Screen-AI-Tester/1.3',
          Authorization: `Bearer ${trimmedKey}`,
        },
        signal: abortController.signal,
      });

      const bodyText = await response.text();
      if (!response.ok) {
        throw createHttpError(response.status, bodyText);
      }

      const parsed = JSON.parse(bodyText) as OpenAiModelsResponse;
      const rawList = Array.isArray(parsed.data) ? parsed.data : [];
      const seen = new Set<string>();
      const collected: GeminiModelOption[] = [];

      for (const item of rawList) {
        const id = (item.id ?? '').trim();
        if (!id) continue;
        const lower = id.toLowerCase();
        if (seen.has(lower)) continue;

        // Skip non-chat audio/embedding/moderation/image-gen-only models
        if (
          lower.includes('embedding') ||
          lower.includes('whisper') ||
          lower.includes('tts') ||
          lower.includes('dall-e') ||
          lower.includes('moderation') ||
          lower.includes('rerank') ||
          lower.includes('babbage') ||
          lower.includes('davinci')
        ) {
          continue;
        }

        seen.add(lower);
        collected.push({
          id,
          label: id,
          description: item.owned_by
            ? `Nhà cung cấp: ${item.owned_by} (qua ${baseUrl})`
            : `Mô hình khả dụng từ ${baseUrl}`,
        });
      }

      const scoreModel = (id: string): number => {
        const l = id.toLowerCase();
        let score = 0;
        if (l.includes('gpt-4o-mini')) score += 1000;
        else if (l.includes('gpt-4o')) score += 950;
        else if (l.includes('sonnet')) score += 920;
        else if (l.includes('gemini') && l.includes('flash')) score += 900;
        else if (l.includes('haiku')) score += 850;
        else if (l.includes('gpt-4.1') || l.includes('gpt-5')) score += 880;
        else if (l.includes('opus') || l.includes('pro')) score += 700;
        else score += 300;
        return score;
      };

      collected.sort((a, b) => scoreModel(b.id) - scoreModel(a.id));

      return {
        ok: true,
        models: collected,
        recommendedModel: collected[0]?.id,
      };
    } catch (err) {
      const classified = classifyAiError(err, false, 'OpenAI / API Proxy');
      return {
        ok: false,
        models: [],
        error: classified.message,
      };
    } finally {
      clearTimeout(timer);
    }
  }
}
