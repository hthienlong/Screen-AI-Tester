import type { InputBindingItem, InputDeviceType } from '../types/input';

const NUMPAD_KEYS = new Set([
  'num0',
  'num1',
  'num2',
  'num3',
  'num4',
  'num5',
  'num6',
  'num7',
  'num8',
  'num9',
  'numdec',
  'numadd',
  'numsub',
  'nummult',
  'numdiv',
]);

const NAMED_KEYS: Record<string, string> = {
  space: 'Space',
  tab: 'Tab',
  backspace: 'Backspace',
  delete: 'Delete',
  insert: 'Insert',
  return: 'Return',
  enter: 'Return',
  up: 'Up',
  down: 'Down',
  left: 'Left',
  right: 'Right',
  home: 'Home',
  end: 'End',
  pageup: 'PageUp',
  pagedown: 'PageDown',
  printscreen: 'PrintScreen',
  plus: 'Plus',
  capslock: 'Capslock',
  numlock: 'Numlock',
  scrolllock: 'Scrolllock',
};

export function normalizeKeyboardAccelerator(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (trimmed === '+') return 'Plus';

  const parts = trimmed
    .split('+')
    .map((p) => p.trim())
    .filter(Boolean);

  const normalized = parts.map((part) => {
    const lower = part.toLowerCase();
    if (lower === 'ctrl' || lower === 'control' || lower === 'commandorcontrol') {
      return 'Control';
    }
    if (lower === 'shift') return 'Shift';
    if (lower === 'alt') return 'Alt';
    if (lower === 'meta' || lower === 'win' || lower === 'super') return 'Super';
    if (/^f([1-9]|1[0-9]|2[0-4])$/i.test(part)) return part.toUpperCase();
    if (NUMPAD_KEYS.has(lower)) return lower;
    if (NAMED_KEYS[lower]) return NAMED_KEYS[lower];
    if (part.length === 1) return /^[a-z]$/i.test(part) ? part.toUpperCase() : part;
    return part;
  });

  return normalized.join('+');
}

export function normalizeBindingCode(type: InputDeviceType, code: string): string {
  const trimmed = code.trim();
  if (!trimmed) return '';
  if (type === 'keyboard') {
    return normalizeKeyboardAccelerator(trimmed);
  }
  return trimmed.toUpperCase();
}

export function findBindingConflict(
  bindings: InputBindingItem[],
  type: InputDeviceType,
  code: string,
  ignoreBindingId?: string
): InputBindingItem | undefined {
  const normalizedTarget = normalizeBindingCode(type, code).toUpperCase();
  if (!normalizedTarget) return undefined;

  return bindings.find(
    (b) =>
      b.id !== ignoreBindingId &&
      b.type === type &&
      normalizeBindingCode(b.type, b.code).toUpperCase() === normalizedTarget
  );
}
