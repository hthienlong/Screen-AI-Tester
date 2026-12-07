import { z } from 'zod';
import type { AiAnalysisResponse, QuestionType } from '../types/ai';

const QUESTION_TYPES: readonly [QuestionType, ...QuestionType[]] = [
  'multiple_choice',
  'true_false',
  'fill_in_blank',
  'short_answer',
  'numerical',
  'programming',
  'unknown',
];

const aiResponseSchema = z.object({
  success: z.boolean(),
  question_type: z.enum(QUESTION_TYPES),
  question: z.string(),
  answer: z.string(),
  answer_content: z.string(),
  explanation: z.string(),
  confidence: z.number().min(0).max(1),
});

export function redactSensitiveText(text: string): string {
  // Strip Google (AIza..., AQ....), Anthropic (sk-ant-...), OpenAI/Proxy (sk-...), or query key params
  return text
    .replace(/AIza[0-9A-Za-z\-_]{20,}/g, '[REDACTED_API_KEY]')
    .replace(/AQ\.[0-9A-Za-z\-_]{20,}/g, '[REDACTED_API_KEY]')
    .replace(/sk-ant-[0-9A-Za-z\-_]{16,}/g, '[REDACTED_API_KEY]')
    .replace(/sk-[0-9A-Za-z\-_]{16,}/g, '[REDACTED_API_KEY]')
    .replace(/key=[0-9A-Za-z\-_.]{16,}/gi, 'key=[REDACTED]');
}

export function maskApiKey(apiKey: string): string {
  const trimmed = apiKey.trim();
  if (!trimmed) return '';
  if (trimmed.length <= 8) return '••••••••';
  return `${trimmed.slice(0, 4)}••••••••${trimmed.slice(-4)}`;
}

/**
 * Extracts raw JSON object text even if a model occasionally wraps output in ```json ... ``` fences.
 */
export function extractJsonText(rawText: string): string {
  const trimmed = rawText.trim();
  const fencedMatch = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (fencedMatch && fencedMatch[1]) {
    return fencedMatch[1].trim();
  }
  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    return trimmed.slice(firstBrace, lastBrace + 1);
  }
  return trimmed;
}

export type ValidationResult =
  | { ok: true; data: AiAnalysisResponse }
  | { ok: false; error: string };

export function parseAndValidateAiResponse(rawText: string): ValidationResult {
  if (!rawText || !rawText.trim()) {
    return { ok: false, error: 'AI trả về phản hồi rỗng.' };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(extractJsonText(rawText));
  } catch {
    return { ok: false, error: 'Phản hồi từ AI không phải JSON hợp lệ.' };
  }

  if (!parsed || typeof parsed !== 'object') {
    return { ok: false, error: 'Phản hồi JSON từ AI không phải đối tượng hợp lệ.' };
  }

  // Coerce minor type edge cases safely before strict Zod check (e.g. clamp confidence, normalize unknown question_type)
  const rawObj = parsed as Record<string, unknown>;
  const rawType = typeof rawObj.question_type === 'string' ? rawObj.question_type.trim() : 'unknown';
  const normalizedType = (QUESTION_TYPES as readonly string[]).includes(rawType)
    ? rawType
    : 'unknown';

  const rawConf = typeof rawObj.confidence === 'number' && Number.isFinite(rawObj.confidence)
    ? Math.max(0, Math.min(1, rawObj.confidence))
    : 0;

  const candidate = {
    success: typeof rawObj.success === 'boolean' ? rawObj.success : false,
    question_type: normalizedType,
    question: typeof rawObj.question === 'string' ? rawObj.question.trim() : '',
    answer: typeof rawObj.answer === 'string' ? rawObj.answer.trim() : '',
    answer_content: typeof rawObj.answer_content === 'string' ? rawObj.answer_content.trim() : '',
    explanation: typeof rawObj.explanation === 'string' ? rawObj.explanation.trim() : '',
    confidence: rawConf,
  };

  const checked = aiResponseSchema.safeParse(candidate);
  if (!checked.success) {
    return {
      ok: false,
      error: `Dữ liệu JSON từ AI thiếu trường bắt buộc: ${checked.error.issues
        .map((i) => i.path.join('.'))
        .join(', ')}`,
    };
  }

  return { ok: true, data: checked.data };
}

export const QUESTION_TYPE_LABELS: Record<QuestionType, string> = {
  multiple_choice: 'Trắc nghiệm',
  true_false: 'Đúng / Sai',
  fill_in_blank: 'Điền khuyết',
  short_answer: 'Trả lời ngắn',
  numerical: 'Đáp án số',
  programming: 'Lập trình / Thuật toán',
  unknown: 'Không xác định',
};
