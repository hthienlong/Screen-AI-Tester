import type { InputBindingItem, InputDeviceType } from '../types/input';

export function normalizeKeyboardAccelerator(raw: string): string {
  const parts = raw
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
    if (part.length === 1) return part.toUpperCase();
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
