/** Presence palette: high-contrast hues that read well on the light canvas. */
export const PRESENCE_COLORS = [
  '#E8622C', // vermilion
  '#0F8B8D', // lagoon
  '#7B5CD6', // iris
  '#D6336C', // raspberry
  '#2F9E44', // fern
  '#1C7ED6', // cobalt
  '#E0A100', // saffron
  '#AE3EC9', // orchid
] as const;

export function hashString(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function colorForUser(userId: string): string {
  return PRESENCE_COLORS[hashString(userId) % PRESENCE_COLORS.length]!;
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  const first = parts[0]![0] ?? '';
  const last = parts.length > 1 ? (parts[parts.length - 1]![0] ?? '') : '';
  return (first + last).toUpperCase();
}

/** Sticky-note and shape fill swatches. */
export const STICKY_COLORS = ['#FFE58F', '#FFC9A8', '#C3F0CA', '#B8E1FF', '#E5D4FF', '#FFD0E0'] as const;
export const INK_COLORS = ['#1E1B2E', '#E8622C', '#0F8B8D', '#7B5CD6', '#D6336C', '#2F9E44'] as const;

/** Kanban label palette. */
export const LABEL_COLORS = ['#E8622C', '#0F8B8D', '#7B5CD6', '#D6336C', '#2F9E44', '#1C7ED6', '#E0A100', '#6B7280'] as const;
