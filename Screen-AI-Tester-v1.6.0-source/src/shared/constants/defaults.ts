import type { InputActionMetadata, InputBindingItem, InputSettings, MouseButtonCode } from '../types/input';
import type { DefaultInputBindingView, MouseInputMode, ThemeMode } from '../types/app';
import type { AiProviderId, AiSettings, GeminiModelOption, QuestionType } from '../types/ai';
import type { ScreenshotSettings } from '../types/capture';
import type { OverlaySettings } from '../types/overlay';

export const DEFAULT_OVERLAY_SETTINGS: OverlaySettings = {
  showOverlay: true,
  windowsNotificationEnabled: false,
  windowsNotificationSilent: true,
  minimalMode: true,
  hideWhileLoading: true,
  dismissOnRightClick: true,
  position: 'top-right',
  customX: null,
  customY: null,
  width: 240,
  height: 76,
  opacity: 0.62,
  autoDismissEnabled: true,
  autoDismissSeconds: 5,
  showExplanation: false,
  showConfidence: false,
};

export const QUESTION_TYPE_LABELS: Record<QuestionType, string> = {
  multiple_choice: 'Trắc nghiệm',
  true_false: 'Đúng / Sai',
  fill_in_blank: 'Điền khuyết',
  short_answer: 'Trả lời ngắn',
  numerical: 'Đáp án số',
  programming: 'Lập trình / Thuật toán',
  unknown: 'Không xác định',
};

export const APP_META = {
  name: 'Screen AI Tester',
  githubRepo: 'hthienlong/Screen-AI-Tester',
  defaultModel: 'gemini-2.5-flash',
  defaultTheme: 'dark' as ThemeMode,
  defaultMouseMode: 'exclusive' as MouseInputMode,
  defaultAutoDismissSeconds: 5,
} as const;

export const AI_PROVIDER_META: Record<
  AiProviderId,
  {
    id: AiProviderId;
    name: string;
    shortName: string;
    consoleName: string;
    consoleUrl: string;
    keyPlaceholder: string;
    defaultModel: string;
    defaultFastModel: string;
    defaultDeepModel: string;
  }
> = {
  gemini: {
    id: 'gemini',
    name: 'Google Gemini',
    shortName: 'Gemini',
    consoleName: 'Google AI Studio (aistudio.google.com)',
    consoleUrl: 'https://aistudio.google.com/apikey',
    keyPlaceholder: 'AIza... hoặc AQ....',
    defaultModel: 'gemini-2.5-flash',
    defaultFastModel: 'gemini-3.5-flash-lite',
    defaultDeepModel: 'gemini-3.8-flash',
  },
  claude: {
    id: 'claude',
    name: 'Anthropic Claude',
    shortName: 'Claude',
    consoleName: 'Anthropic Console (console.anthropic.com)',
    consoleUrl: 'https://console.anthropic.com/settings/keys',
    keyPlaceholder: 'sk-ant-api03-...',
    defaultModel: 'claude-sonnet-4-5',
    defaultFastModel: 'claude-haiku-4-5',
    defaultDeepModel: 'claude-sonnet-4-5',
  },
  custom: {
    id: 'custom',
    name: 'OpenAI / API Trung gian (Proxy)',
    shortName: 'API Proxy',
    consoleName: 'Trang bán API / OpenAI / OpenRouter (chuẩn OpenAI)',
    consoleUrl: 'https://platform.openai.com/api-keys',
    keyPlaceholder: 'sk-...',
    defaultModel: 'gpt-4o-mini',
    defaultFastModel: 'gpt-4o-mini',
    defaultDeepModel: 'gpt-4o',
  },
};

export const DEFAULT_CUSTOM_BASE_URL = 'https://api.openai.com/v1';

export const GEMINI_FAST_CHAIN: readonly string[] = [
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite',
];

export const GEMINI_DEEP_CHAIN: readonly string[] = [
  'gemini-3.8-flash',
  'gemini-3.7-flash',
  'gemini-3.6-flash',
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite',
];

/** Excluded because Google redirects gemini-3.5-flash to gemini-3.6-flash (shared RPD quota) */
export const GEMINI_EXCLUDED_FALLBACK_MODELS = new Set<string>(['gemini-3.5-flash']);

export const TRACKED_GEMINI_QUOTA_MODELS: readonly {
  modelId: string;
  label: string;
  tier: 'deep' | 'fast';
  dailyLimit: number;
}[] = [
  { modelId: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash', tier: 'deep', dailyLimit: 20 },
  { modelId: 'gemini-3.7-flash', label: 'Gemini 3.7 Flash', tier: 'deep', dailyLimit: 20 },
  { modelId: 'gemini-3.6-flash', label: 'Gemini 3.6 Flash', tier: 'deep', dailyLimit: 20 },
  {
    modelId: 'gemini-3.5-flash-lite',
    label: 'Gemini 3.5 Flash-Lite',
    tier: 'fast',
    dailyLimit: 500,
  },
  {
    modelId: 'gemini-3.1-flash-lite',
    label: 'Gemini 3.1 Flash-Lite',
    tier: 'fast',
    dailyLimit: 500,
  },
];

export const DEFAULT_AI_SETTINGS: AiSettings = {
  provider: 'gemini',
  model: 'gemini-3.5-flash-lite',
  fastModel: 'gemini-3.5-flash-lite',
  deepModel: 'gemini-3.8-flash',
  providerModels: {
    gemini: 'gemini-3.5-flash-lite',
    claude: 'claude-sonnet-4-5',
    custom: 'gpt-4o-mini',
  },
  providerModeModels: {
    gemini: {
      fast: 'gemini-3.5-flash-lite',
      deep: 'gemini-3.8-flash',
    },
    claude: {
      fast: 'claude-haiku-4-5',
      deep: 'claude-sonnet-4-5',
    },
    custom: {
      fast: 'gpt-4o-mini',
      deep: 'gpt-4o',
    },
  },
  customBaseUrl: DEFAULT_CUSTOM_BASE_URL,
  claudeBaseUrl: '',
  timeoutMs: 0,
  autoModelFallback: true,
  regionAnalysisMode: 'deep',
};

export const GEMINI_MODEL_OPTIONS: GeminiModelOption[] = [
  {
    id: 'gemini-2.5-flash',
    label: 'Gemini 2.5 Flash (Khuyên dùng)',
    description: 'Nhanh, chính xác cao với ảnh văn bản/trắc nghiệm/code, tối ưu chi phí.',
  },
  {
    id: 'gemini-2.5-pro',
    label: 'Gemini 2.5 Pro',
    description: 'Suy luận sâu cho bài toán khó, thuật toán (DSA) và phân tích code phức tạp.',
  },
  {
    id: 'gemini-2.0-flash',
    label: 'Gemini 2.0 Flash',
    description: 'Phản hồi rất nhanh, phù hợp câu hỏi trắc nghiệm ngắn và kiến thức tổng quát.',
  },
];

export const CLAUDE_MODEL_OPTIONS: GeminiModelOption[] = [
  {
    id: 'claude-sonnet-4-5',
    label: 'Claude Sonnet 4.5 (Khuyên dùng)',
    description: 'Cân bằng tốc độ và độ chính xác cực cao cho trắc nghiệm, KTMT, lập trình và toán.',
  },
  {
    id: 'claude-haiku-4-5',
    label: 'Claude Haiku 4.5 (Nhanh & Tiết kiệm)',
    description: 'Phản hồi siêu nhanh, chi phí thấp, phù hợp câu hỏi ngắn và trắc nghiệm phổ thông.',
  },
  {
    id: 'claude-opus-4-1',
    label: 'Claude Opus 4.1 (Suy luận sâu)',
    description: 'Độ chính xác tối đa cho câu hỏi suy luận phức tạp, Assembly và thuật toán nâng cao.',
  },
  {
    id: 'claude-3-7-sonnet-latest',
    label: 'Claude 3.7 Sonnet',
    description: 'Mô hình ổn định, đọc ảnh và phân tích câu hỏi rõ ràng.',
  },
];

export const CUSTOM_MODEL_OPTIONS: GeminiModelOption[] = [
  {
    id: 'gpt-4o-mini',
    label: 'GPT-4o mini (Nhanh & Rẻ)',
    description: 'Nhanh, hỗ trợ đọc ảnh màn hình tốt, có mặt trên hầu hết trang bán API.',
  },
  {
    id: 'gpt-4o',
    label: 'GPT-4o',
    description: 'Độ chính xác cao với ảnh câu hỏi trắc nghiệm, toán, code và KTMT.',
  },
  {
    id: 'claude-sonnet-4-5',
    label: 'Claude Sonnet 4.5 (qua Proxy)',
    description: 'Dành cho trang bán API Proxy cung cấp model Claude chuẩn OpenAI.',
  },
  {
    id: 'gemini-2.5-flash',
    label: 'Gemini 2.5 Flash (qua Proxy)',
    description: 'Dành cho trang bán API Proxy cung cấp model Gemini chuẩn OpenAI.',
  },
];

export function getDefaultModelsForProvider(provider: AiProviderId): GeminiModelOption[] {
  if (provider === 'claude') return CLAUDE_MODEL_OPTIONS;
  if (provider === 'custom') return CUSTOM_MODEL_OPTIONS;
  return GEMINI_MODEL_OPTIONS;
}

export const DEFAULT_SCREENSHOT_SETTINGS: ScreenshotSettings = {
  monitorSelection: 'cursor',
  imageFormat: 'jpeg',
  imageQuality: 90,
  maxResolution: '1920',
};

export const INPUT_ACTIONS: InputActionMetadata[] = [
  {
    id: 'capture_full',
    label: 'Chụp & Phân tích — Chế độ Nhanh',
    description:
      'Câu dễ / trắc nghiệm nhanh: chụp toàn màn hình và dùng model Chế độ Nhanh bạn đã chọn (mặc định Flash-Lite / Haiku / mini) để trả lời cực nhanh và tiết kiệm.',
  },
  {
    id: 'capture_deep',
    label: 'Chụp & Phân tích — Chế độ Sâu',
    description:
      'Câu khó, tính toán, code, suy luận nhiều bước: dùng model Chế độ Sâu bạn đã chọn (mặc định 3.8 Flash / Argon / Sonnet / Opus / GPT-4o) để đạt độ chính xác tối đa.',
  },
  {
    id: 'capture_region',
    label: 'Chụp vùng chọn',
    description: 'Mở lớp phủ kéo chọn vùng màn hình (thả chuột là tự chụp ngay, Esc huỷ).',
  },
  {
    id: 'dismiss_overlay',
    label: 'Đóng lớp phủ kết quả',
    description: 'Đóng ngay cửa sổ hiển thị đáp án AI (hoặc huỷ ngay lập tức kết nối AI đang chạy).',
  },
  {
    id: 'toggle_overlay',
    label: 'Ẩn / Hiện lớp phủ',
    description: 'Ẩn hoặc hiện lại cửa sổ kết quả AI gần nhất.',
  },
];

export const DEFAULT_INPUT_BINDINGS: InputBindingItem[] = [
  { id: 'kb-capture-full', action: 'capture_full', type: 'keyboard', code: 'F8' },
  { id: 'kb-capture-deep', action: 'capture_deep', type: 'keyboard', code: 'Alt+F8' },
  { id: 'kb-capture-region', action: 'capture_region', type: 'keyboard', code: 'Shift+F8' },
  { id: 'kb-dismiss-overlay', action: 'dismiss_overlay', type: 'keyboard', code: 'F9' },
  { id: 'kb-toggle-overlay', action: 'toggle_overlay', type: 'keyboard', code: 'F10' },
  { id: 'ms-capture-full', action: 'capture_full', type: 'mouse', code: 'M4' },
  { id: 'ms-capture-region', action: 'capture_region', type: 'mouse', code: 'M5' },
  { id: 'ms-dismiss-overlay', action: 'dismiss_overlay', type: 'mouse', code: 'M3' },
];

export const DEFAULT_INPUT_SETTINGS: InputSettings = {
  mouseEnabled: true,
  mouseMode: 'exclusive',
  bindings: DEFAULT_INPUT_BINDINGS,
};

export const MOUSE_BUTTON_LABELS: Record<string, string> = {
  LMB: 'Chuột trái (LMB)',
  RMB: 'Chuột phải (RMB)',
  M3: 'Chuột giữa (M3)',
  M4: 'Chuột 4 (M4 / Back)',
  M5: 'Chuột 5 (M5 / Forward)',
  WHEEL_UP: 'Cuộn lên (Wheel Up)',
  WHEEL_DOWN: 'Cuộn xuống (Wheel Down)',
};

export function formatMouseButtonLabel(code: MouseButtonCode): string {
  return MOUSE_BUTTON_LABELS[code] ?? `Nút chuột phụ (${code})`;
}

export function formatKeyboardLabel(code: string): string {
  return code
    .split('+')
    .map((part) => {
      const lower = part.trim().toLowerCase();
      if (lower === 'commandorcontrol' || lower === 'control') return 'Ctrl';
      if (lower === 'plus') return '+';
      if (lower === 'return') return 'Enter';
      if (lower === 'numadd') return 'Num +';
      if (lower === 'numsub') return 'Num -';
      if (lower === 'nummult') return 'Num *';
      if (lower === 'numdiv') return 'Num /';
      if (lower === 'numdec') return 'Num .';
      if (/^num([0-9])$/.test(lower)) return `Num ${lower.slice(3)}`;
      return part.trim();
    })
    .filter(Boolean)
    .join(' + ');
}

export function getActionLabel(actionId: string): string {
  return INPUT_ACTIONS.find((item) => item.id === actionId)?.label ?? actionId;
}

export const DEFAULT_BINDINGS_VIEW: DefaultInputBindingView[] = INPUT_ACTIONS.map((action) => {
  const kb = DEFAULT_INPUT_BINDINGS.filter((b) => b.action === action.id && b.type === 'keyboard')
    .map((b) => formatKeyboardLabel(b.code))
    .join(', ');
  const ms = DEFAULT_INPUT_BINDINGS.filter((b) => b.action === action.id && b.type === 'mouse')
    .map((b) => formatMouseButtonLabel(b.code))
    .join(', ');

  return {
    action: action.id,
    label: action.label,
    keyboard: kb || 'Chưa gán',
    mouse: ms || 'Chưa gán',
  };
});
