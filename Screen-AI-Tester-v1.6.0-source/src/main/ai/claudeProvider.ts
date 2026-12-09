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

const CLAUDE_JSON_CONTRACT_REMINDER = `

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

const ANTHROPIC_API_BASE = 'https://api.anthropic.com/v1';
const ANTHROPIC_VERSION = '2023-06-01';

function normalizeAnthropicBaseUrl(raw?: string): string {
  const trimmed = (raw ?? '').trim().replace(/\/+$/, '');
  if (!trimmed) return ANTHROPIC_API_BASE;
  const withoutEndpoint = trimmed
    .replace(/\/messages$/i, '')
    .replace(/\/models$/i, '')
    .replace(/\/+$/, '');
  try {
    const parsed = new URL(withoutEndpoint);
    const pathname = parsed.pathname.replace(/\/+$/, '');
    if (!pathname) return `${parsed.origin}/v1`;
    return `${parsed.origin}${pathname}`;
  } catch {
    return withoutEndpoint;
  }
}

function buildAnthropicHeaders(apiKey: string, isCustomBaseUrl: boolean): Record<string, string> {
  const headers: Record<string, string> = {
    'content-type': 'application/json',
    Accept: 'application/json',
    'User-Agent': 'Screen-AI-Tester/1.3',
    'x-api-key': apiKey,
    'anthropic-version': ANTHROPIC_VERSION,
  };
  if (isCustomBaseUrl) {
    headers.Authorization = `Bearer ${apiKey}`;
  }
  return headers;
}

const SUBMIT_ANSWER_TOOL = {
  name: 'submit_answer',
  description:
    'Submit the structured visual question-answering result. Always write step-by-step reasoning in explanation BEFORE deciding the final answer.',
  input_schema: {
    type: 'object',
    properties: {
      success: {
        type: 'boolean',
        description:
          'True if a readable question/problem was identified and solved; false only if unreadable or no question exists.',
      },
      question_type: {
        type: 'string',
        enum: [
          'multiple_choice',
          'true_false',
          'fill_in_blank',
          'short_answer',
          'numerical',
          'programming',
          'unknown',
        ],
        description: 'Classification of the identified question.',
      },
      question: {
        type: 'string',
        description: 'Concise summary of the identified question or problem.',
      },
      explanation: {
        type: 'string',
        description:
          'Step-by-step verification written FIRST before deciding the final answer. For multi-select, verify every option (A, B, C, D, E) as True/False.',
      },
      answer: {
        type: 'string',
        description:
          'Ultra-concise final answer matching explanation (e.g. "D", "A, B, C, E", or exact value like "3").',
      },
      answer_content: {
        type: 'string',
        description: 'Concise text of the chosen answer option(s) or brief value label.',
      },
      confidence: {
        type: 'number',
        description: 'Estimated confidence score between 0 and 1.',
      },
    },
    required: [
      'success',
      'question_type',
      'question',
      'explanation',
      'answer',
      'answer_content',
      'confidence',
    ],
  },
};

interface AnthropicContentBlock {
  type?: string;
  text?: string;
  name?: string;
  input?: Record<string, unknown>;
}

interface AnthropicMessageResponse {
  content?: AnthropicContentBlock[];
  error?: {
    type?: string;
    message?: string;
  };
}

interface AnthropicModelEntry {
  id?: string;
  display_name?: string;
}

interface AnthropicModelsResponse {
  data?: AnthropicModelEntry[];
  error?: {
    type?: string;
    message?: string;
  };
}

function normalizeAnthropicMediaType(
  mimeType: string
): 'image/jpeg' | 'image/png' | 'image/gif' | 'image/webp' {
  const lower = mimeType.toLowerCase().trim();
  if (lower === 'image/png') return 'image/png';
  if (lower === 'image/webp') return 'image/webp';
  if (lower === 'image/gif') return 'image/gif';
  return 'image/jpeg';
}

function createHttpError(status: number, bodyText: string): Error & { status: number } {
  const err = new Error(bodyText || `HTTP ${status}`) as Error & { status: number };
  err.status = status;
  return err;
}

export class ClaudeProvider implements IAIProvider {
  public readonly id = 'claude';

  public async analyzeImage(input: AnalyzeImageInput): Promise<AnalyzeImageOutcome> {
    const trimmedKey = input.apiKey.trim();
    if (!trimmedKey) {
      return {
        ok: false,
        error: {
          code: 'NO_API_KEY',
          message:
            'Chưa cấu hình Anthropic Claude API Key. Hãy nhập API Key trong mục Cấu hình AI.',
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

    try {
      const baseUrl = normalizeAnthropicBaseUrl(input.baseUrl);
      const isCustom = Boolean(input.baseUrl && input.baseUrl.trim().length > 0);
      const isFast = input.analysisMode === 'fast';
      const promptText = isFast ? USER_ANALYSIS_PROMPT_FAST : USER_ANALYSIS_PROMPT;
      const maxTokens = isFast ? 768 : 2048;

      const sendMessage = async (useToolChoice: boolean) => {
        const payload: Record<string, unknown> = {
          model: input.model.trim(),
          max_tokens: maxTokens,
          temperature: 0.1,
          system: useToolChoice
            ? SYSTEM_INSTRUCTION
            : `${SYSTEM_INSTRUCTION}${CLAUDE_JSON_CONTRACT_REMINDER}`,
          messages: [
            {
              role: 'user',
              content: [
                {
                  type: 'image',
                  source: {
                    type: 'base64',
                    media_type: normalizeAnthropicMediaType(input.mimeType),
                    data: input.imageBase64,
                  },
                },
                {
                  type: 'text',
                  text: promptText,
                },
              ],
            },
          ],
        };

        if (useToolChoice) {
          payload.tools = [SUBMIT_ANSWER_TOOL];
          payload.tool_choice = { type: 'tool', name: 'submit_answer' };
        }

        const response = await fetch(`${baseUrl}/messages`, {
          method: 'POST',
          headers: buildAnthropicHeaders(trimmedKey, isCustom),
          body: JSON.stringify(payload),
          signal: internalAbort.signal,
        });
        const bodyText = await response.text();
        return { response, bodyText };
      };

      let { response, bodyText } = await sendMessage(true);

      // Some Anthropic-to-Gemini proxies reject tools/tool_choice with HTTP 400/422 -> retry once with plain JSON mode
      if (
        !response.ok &&
        (response.status === 400 || response.status === 422) &&
        /tool|function|schema|unsupported|invalid/i.test(bodyText)
      ) {
        ({ response, bodyText } = await sendMessage(false));
      }

      if (!response.ok) {
        throw createHttpError(response.status, bodyText);
      }

      const parsedBody = JSON.parse(bodyText) as AnthropicMessageResponse;
      const blocks = Array.isArray(parsedBody.content) ? parsedBody.content : [];

      const toolBlock = blocks.find(
        (b) => b.type === 'tool_use' && b.input && typeof b.input === 'object'
      );

      let rawJson = '';
      if (toolBlock?.input) {
        rawJson = JSON.stringify(toolBlock.input);
      } else {
        rawJson = blocks
          .filter((b) => b.type === 'text' && typeof b.text === 'string')
          .map((b) => b.text as string)
          .join('\n')
          .trim();
      }

      const validated = parseAndValidateAiResponse(rawJson);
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
        error: classifyAiError(err, timedOut, 'Anthropic Claude'),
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
        message: 'Vui lòng nhập Anthropic Claude API Key trước khi kiểm tra kết nối.',
        errorCode: 'NO_API_KEY',
      };
    }

    const abortController = new AbortController();
    let timedOut = false;
    const effectiveTimeoutMs = timeoutMs > 0 ? timeoutMs : 20_000;
    const timer = setTimeout(() => {
      timedOut = true;
      abortController.abort();
    }, effectiveTimeoutMs);

    try {
      const baseUrl = normalizeAnthropicBaseUrl(baseUrlRaw);
      const isCustom = Boolean(baseUrlRaw && baseUrlRaw.trim().length > 0);
      const response = await fetch(`${baseUrl}/messages`, {
        method: 'POST',
        headers: buildAnthropicHeaders(trimmedKey, isCustom),
        body: JSON.stringify({
          model: trimmedModel,
          max_tokens: 32,
          temperature: 0,
          messages: [{ role: 'user', content: 'Reply with a single word: OK' }],
        }),
        signal: abortController.signal,
      });

      const bodyText = await response.text();
      if (!response.ok) {
        throw createHttpError(response.status, bodyText);
      }

      const parsed = JSON.parse(bodyText) as AnthropicMessageResponse;
      const replyText = (parsed.content ?? [])
        .filter((b) => b.type === 'text' && typeof b.text === 'string')
        .map((b) => (b.text as string).trim())
        .join(' ')
        .trim();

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
      const classified = classifyAiError(err, timedOut, 'Anthropic Claude');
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
        error: 'Vui lòng nhập Anthropic Claude API Key trước khi tải danh sách mô hình.',
      };
    }

    const abortController = new AbortController();
    const timer = setTimeout(() => abortController.abort(), 15_000);

    try {
      const baseUrl = normalizeAnthropicBaseUrl(baseUrlRaw);
      const isCustom = Boolean(baseUrlRaw && baseUrlRaw.trim().length > 0);
      const headers = buildAnthropicHeaders(trimmedKey, isCustom);
      delete headers['content-type'];

      const response = await fetch(`${baseUrl}/models?limit=100`, {
        headers,
        signal: abortController.signal,
      });

      const bodyText = await response.text();
      if (!response.ok) {
        throw createHttpError(response.status, bodyText);
      }

      const parsed = JSON.parse(bodyText) as AnthropicModelsResponse;
      const items = Array.isArray(parsed.data) ? parsed.data : [];
      const seen = new Set<string>();
      const collected: GeminiModelOption[] = [];

      for (const item of items) {
        const id = (item.id ?? '').trim();
        if (!id) continue;
        const lower = id.toLowerCase();
        if (seen.has(lower)) continue;
        // Official Anthropic only returns claude-* models, while custom proxies (e.g. gemini-* via Anthropic gateway) may use other prefixes
        if (!isCustom && !lower.startsWith('claude-')) continue;
        seen.add(lower);
        collected.push({
          id,
          label: item.display_name ? `${item.display_name} (${id})` : id,
          description: isCustom
            ? `Mô hình khả dụng từ ${baseUrl}`
            : 'Mô hình Anthropic Claude khả dụng với API Key của bạn.',
        });
      }

      // Rank Sonnet -> Haiku -> Gemini Flash/Argon -> Opus, preferring newer versions and non-max variants first
      const scoreModel = (id: string): number => {
        const l = id.toLowerCase();
        let score = 0;
        if (l.includes('sonnet')) score += 1000;
        else if (l.includes('haiku')) score += 880;
        else if (l.includes('gemini') && l.includes('flash')) score += 860;
        else if (l.includes('gemini') && (l.includes('argon') || l.includes('pro'))) score += 840;
        else if (l.includes('opus')) score += 600;
        else score += 200;

        if (l.includes('5-5') || l.includes('5.5')) score += 140;
        else if (/(?:^|[-.])5(?:[-.]|$)/.test(l)) score += 120;
        else if (l.includes('4-8') || l.includes('4.8')) score += 105;
        else if (l.includes('4-7') || l.includes('4.7')) score += 100;
        else if (l.includes('4-6') || l.includes('4.6')) score += 95;
        else if (l.includes('4-5') || l.includes('4.5')) score += 90;
        else if (l.includes('4-1') || l.includes('4.1')) score += 70;
        else if (l.includes('-4-') || l.endsWith('-4')) score += 60;
        else if (l.includes('3-8') || l.includes('3.8')) score += 55;
        else if (l.includes('3-7') || l.includes('3.7')) score += 45;
        else if (l.includes('3-5') || l.includes('3.5')) score += 30;

        if (l.includes('latest')) score += 15;
        if (l.includes('-max') || l.includes('-high')) score -= 5;
        return score;
      };

      collected.sort((a, b) => scoreModel(b.id) - scoreModel(a.id));

      return {
        ok: true,
        models: collected,
        recommendedModel: collected[0]?.id,
      };
    } catch (err) {
      const classified = classifyAiError(err, false, 'Anthropic Claude');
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
