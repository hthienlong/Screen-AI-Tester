import type { InputActionMetadata, InputBindingItem, InputSettings, MouseButtonCode } from '../types/input';
import type { DefaultInputBindingView, MouseInputMode, ThemeMode } from '../types/app';
import type { AiSettings, GeminiModelOption, QuestionType } from '../types/ai';
import type { ScreenshotSettings } from '../types/capture';
import type { OverlaySettings } from '../types/overlay';

export const DEFAULT_OVERLAY_SETTINGS: OverlaySettings = {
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
  defaultModel: 'gemini-2.5-flash',
  defaultTheme: 'dark' as ThemeMode,
  defaultMouseMode: 'exclusive' as MouseInputMode,
  defaultAutoDismissSeconds: 5,
} as const;

export const DEFAULT_AI_SETTINGS: AiSettings = {
  provider: 'gemini',
  model: 'gemini-2.5-flash',
  timeoutMs: 30_000,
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

export const DEFAULT_SCREENSHOT_SETTINGS: ScreenshotSettings = {
  monitorSelection: 'cursor',
  imageFormat: 'jpeg',
  imageQuality: 90,
  maxResolution: '1920',
};

export const INPUT_ACTIONS: InputActionMetadata[] = [
  {
    id: 'capture_full',
    label: 'Chụp toàn màn hình',
    description: 'Chụp toàn bộ màn hình đã chọn và gửi phân tích AI.',
  },
  {
    id: 'capture_region',
    label: 'Chụp vùng chọn',
    description: 'Mở lớp phủ kéo chọn vùng màn hình (Enter xác nhận, Esc huỷ).',
  },
  {
    id: 'dismiss_overlay',
    label: 'Đóng lớp phủ kết quả',
    description: 'Đóng ngay cửa sổ hiển thị đáp án AI (hoặc huỷ yêu cầu đang chạy).',
  },
  {
    id: 'toggle_overlay',
    label: 'Ẩn / Hiện lớp phủ',
    description: 'Ẩn hoặc hiện lại cửa sổ kết quả AI gần nhất.',
  },
];

export const DEFAULT_INPUT_BINDINGS: InputBindingItem[] = [
  { id: 'kb-capture-full', action: 'capture_full', type: 'keyboard', code: 'F8' },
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
    .replace(/CommandOrControl/gi, 'Ctrl')
    .replace(/Control/gi, 'Ctrl')
    .replace(/\+/g, ' + ');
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
