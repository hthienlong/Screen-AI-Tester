import { GoogleGenAI, ThinkingLevel, type ThinkingConfig } from '@google/genai';
import type {
  AiAnalysisMode,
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
  GEMINI_RESPONSE_SCHEMA,
  SYSTEM_INSTRUCTION,
  USER_ANALYSIS_PROMPT,
  USER_ANALYSIS_PROMPT_FAST,
} from './promptBuilder';

const DEFAULT_FAST_TIMEOUT_MS = 18_000;
const DEFAULT_DEEP_TIMEOUT_MS = 40_000;

function resolveAttemptTimeoutMs(configuredMs: number, mode: AiAnalysisMode): number {
  if (configuredMs > 0) {
    return configuredMs;
  }
  return mode === 'fast' ? DEFAULT_FAST_TIMEOUT_MS : DEFAULT_DEEP_TIMEOUT_MS;
}

function buildThinkingConfig(modelId: string, mode: AiAnalysisMode): ThinkingConfig | undefined {
  const lower = modelId.trim().toLowerCase();
  // Gemini 3.x family uses thinkingLevel (MINIMAL for Fast speed, MEDIUM for Deep accuracy)
  if (/^gemini-3/.test(lower)) {
    return {
      thinkingLevel: mode === 'fast' ? ThinkingLevel.MINIMAL : ThinkingLevel.MEDIUM,
      includeThoughts: false,
    };
  }
  // Gemini 2.5 family uses numeric thinkingBudget (0 disables slow thinking for Fast; 2048 caps Deep)
  if (/^gemini-2\.5/.test(lower)) {
    return {
      thinkingBudget: mode === 'fast' ? 0 : 2048,
      includeThoughts: false,
    };
  }
  return undefined;
}

function raceWithAbort<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) {
    const err = new Error('Request aborted');
    err.name = 'AbortError';
    return Promise.reject(err);
  }
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => {
      const err = new Error('Request aborted');
      err.name = 'AbortError';
      reject(err);
    };
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (val) => {
        signal.removeEventListener('abort', onAbort);
        resolve(val);
      },
      (err) => {
        signal.removeEventListener('abort', onAbort);
        reject(err);
      }
    );
  });
}

export class GeminiProvider implements IAIProvider {
  public readonly id = 'gemini';

  public async analyzeImage(input: AnalyzeImageInput): Promise<AnalyzeImageOutcome> {
    if (!input.apiKey.trim()) {
      return {
        ok: false,
        error: {
          code: 'NO_API_KEY',
          message: 'Chưa cấu hình Gemini API Key. Hãy nhập API Key trong mục Cấu hình AI.',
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

    const mode: AiAnalysisMode = input.analysisMode ?? 'deep';
    const effectiveTimeoutMs = resolveAttemptTimeoutMs(input.timeoutMs, mode);
    const internalAbort = new AbortController();
    let timedOut = false;

    const onExternalAbort = () => {
      internalAbort.abort();
    };
    input.signal.addEventListener('abort', onExternalAbort, { once: true });

    const timeoutHandle = setTimeout(() => {
      timedOut = true;
      internalAbort.abort();
    }, effectiveTimeoutMs);

    try {
      // Disable @google/genai's hidden 5-attempt exponential backoff retries so RequestManager
      // can fail fast and switch immediately to the next healthy model without 40-76s silent stalls!
      const ai = new GoogleGenAI({
        apiKey: input.apiKey.trim(),
        httpOptions: {
          timeout: effectiveTimeoutMs,
          retryOptions: { attempts: 1 },
        },
      });

      const promptText = mode === 'fast' ? USER_ANALYSIS_PROMPT_FAST : USER_ANALYSIS_PROMPT;
      const thinkingConfig = buildThinkingConfig(input.model, mode);

      const callGenerate = (useThinkingConfig: boolean) =>
        raceWithAbort(
          ai.models.generateContent({
            model: input.model.trim(),
            contents: [
              {
                role: 'user',
                parts: [
                  { text: promptText },
                  {
                    inlineData: {
                      mimeType: input.mimeType,
                      data: input.imageBase64,
                    },
                  },
                ],
              },
            ],
            config: {
              systemInstruction: SYSTEM_INSTRUCTION,
              responseMimeType: 'application/json',
              responseSchema: GEMINI_RESPONSE_SCHEMA,
              temperature: 0.1,
              maxOutputTokens: mode === 'fast' ? 512 : 2048,
              ...(useThinkingConfig && thinkingConfig ? { thinkingConfig } : {}),
              abortSignal: internalAbort.signal,
            },
          }),
          internalAbort.signal
        );

      let response;
      try {
        response = await callGenerate(true);
      } catch (firstErr) {
        // If a specific Gemini model rejects thinkingConfig with HTTP 400, gracefully retry once without it
        const msg = firstErr instanceof Error ? firstErr.message.toLowerCase() : '';
        const status =
          typeof firstErr === 'object' && firstErr !== null && 'status' in firstErr
            ? (firstErr as { status?: unknown }).status
            : undefined;
        if (
          thinkingConfig &&
          !internalAbort.signal.aborted &&
          (status === 400 || msg.includes('thinking'))
        ) {
          response = await callGenerate(false);
        } else {
          throw firstErr;
        }
      }

      const rawText = response.text ?? '';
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
        error: classifyAiError(err, timedOut, 'Google Gemini'),
      };
    } finally {
      clearTimeout(timeoutHandle);
      input.signal.removeEventListener('abort', onExternalAbort);
    }
  }

  public async testConnection(
    apiKey: string,
    model: string,
    timeoutMs = 15_000
  ): Promise<TestConnectionResult> {
    const started = Date.now();
    const trimmedKey = apiKey.trim();
    const trimmedModel = model.trim();

    if (!trimmedKey) {
      return {
        ok: false,
        model: trimmedModel,
        latencyMs: 0,
        message: 'Vui lòng nhập Gemini API Key trước khi kiểm tra kết nối.',
        errorCode: 'NO_API_KEY',
      };
    }

    const abortController = new AbortController();
    let timedOut = false;
    const effectiveTimeoutMs = timeoutMs > 0 ? timeoutMs : 15_000;
    const timer = setTimeout(() => {
      timedOut = true;
      abortController.abort();
    }, effectiveTimeoutMs);

    try {
      const ai = new GoogleGenAI({
        apiKey: trimmedKey,
        httpOptions: {
          timeout: effectiveTimeoutMs,
          retryOptions: { attempts: 1 },
        },
      });
      const response = await raceWithAbort(
        ai.models.generateContent({
          model: trimmedModel,
          contents: 'Reply with a single word: OK',
          config: {
            maxOutputTokens: 8,
            temperature: 0,
            abortSignal: abortController.signal,
          },
        }),
        abortController.signal
      );

      const latencyMs = Math.max(1, Date.now() - started);
      const replyText = (response.text ?? '').trim();
      return {
        ok: true,
        model: trimmedModel,
        latencyMs,
        message: `Kết nối thành công tới ${trimmedModel} (${latencyMs} ms)${
          replyText ? ` · Phản hồi: "${replyText.slice(0, 20)}"` : ''
        }`,
      };
    } catch (err) {
      const classified = classifyAiError(err, timedOut, 'Google Gemini');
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

  public async listModels(apiKey: string): Promise<FetchModelsResult> {
    const trimmedKey = apiKey.trim();
    if (!trimmedKey) {
      return {
        ok: false,
        models: [],
        error: 'Vui lòng nhập Gemini API Key trước khi tải danh sách mô hình.',
      };
    }

    try {
      const ai = new GoogleGenAI({
        apiKey: trimmedKey,
        httpOptions: {
          timeout: 12_000,
          retryOptions: { attempts: 1 },
        },
      });
      const pager = await ai.models.list({ config: { pageSize: 100 } });
      const collected: GeminiModelOption[] = [];

      for await (const model of pager) {
        const rawName = model.name ?? '';
        const id = rawName.replace(/^models\//i, '').trim();
        if (!id) continue;

        const lowerId = id.toLowerCase();
        // Keep Gemini text+vision chat models; skip embeddings, imagen, veo, audio-only, tts, robotics
        if (!lowerId.startsWith('gemini-')) continue;
        if (
          lowerId.includes('embedding') ||
          lowerId.includes('imagen') ||
          lowerId.includes('veo') ||
          lowerId.includes('-tts') ||
          lowerId.includes('native-audio') ||
          lowerId.includes('robotics') ||
          lowerId.includes('computer-use')
        ) {
          continue;
        }

        if (
          Array.isArray(model.supportedActions) &&
          model.supportedActions.length > 0 &&
          !model.supportedActions.includes('generateContent')
        ) {
          continue;
        }

        collected.push({
          id,
          label: model.displayName ? `${model.displayName} (${id})` : id,
          description: model.description || 'Mô hình Google Gemini khả dụng với API Key của bạn.',
        });
      }

      // Rank Flash-Lite / Flash models first (free-tier friendly & fast), then newest versions within each tier
      const scoreModel = (id: string): number => {
        const l = id.toLowerCase();
        let score = 0;
        if (l.includes('flash') && !l.includes('lite') && !l.includes('image')) score += 1000;
        else if (l.includes('flash-lite')) score += 900;
        else if (l.includes('pro')) score += 300;
        else score += 200;

        if (l.includes('latest')) score += 25;
        if (!l.includes('exp') && !l.includes('001') && !l.includes('002')) score += 10;
        const verMatch = l.match(/gemini-(\d+)(?:\.(\d+))?/);
        if (verMatch) {
          score += Number(verMatch[1]) * 40 + Number(verMatch[2] ?? 0) * 4;
        }
        return score;
      };

      collected.sort((a, b) => scoreModel(b.id) - scoreModel(a.id));

      return {
        ok: true,
        models: collected,
        recommendedModel: collected[0]?.id,
      };
    } catch (err) {
      const classified = classifyAiError(err, false, 'Google Gemini');
      return {
        ok: false,
        models: [],
        error: classified.message,
      };
    }
  }
}
