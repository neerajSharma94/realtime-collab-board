import { ArrowUpRight, Circle, Diamond, Eraser, Hand, MousePointer2, Pencil, Square, StickyNote, Type } from 'lucide-react';

export type Tool = 'select' | 'hand' | 'sticky' | 'rect' | 'ellipse' | 'diamond' | 'arrow' | 'draw' | 'text' | 'eraser';

export const TOOLS: { id: Tool; label: string; key: string; icon: typeof Square; edit: boolean }[] = [
  { id: 'select', label: 'Select', key: 'V', icon: MousePointer2, edit: false },
  { id: 'hand', label: 'Pan', key: 'H', icon: Hand, edit: false },
  { id: 'sticky', label: 'Sticky note', key: 'S', icon: StickyNote, edit: true },
  { id: 'rect', label: 'Rectangle', key: 'R', icon: Square, edit: true },
  { id: 'ellipse', label: 'Ellipse', key: 'O', icon: Circle, edit: true },
  { id: 'diamond', label: 'Diamond', key: 'D', icon: Diamond, edit: true },
  { id: 'arrow', label: 'Connector', key: 'A', icon: ArrowUpRight, edit: true },
  { id: 'draw', label: 'Pen', key: 'P', icon: Pencil, edit: true },
  { id: 'text', label: 'Text', key: 'T', icon: Type, edit: true },
  { id: 'eraser', label: 'Eraser', key: 'E', icon: Eraser, edit: true },
];

export const DEFAULT_SIZE: Partial<Record<Tool, { w: number; h: number }>> = {
  sticky: { w: 190, h: 160 },
  rect: { w: 180, h: 100 },
  ellipse: { w: 150, h: 100 },
  diamond: { w: 160, h: 110 },
  text: { w: 260, h: 40 },
};

export const FILLS = ['transparent', '#FFE58F', '#FFC9A8', '#C3F0CA', '#B8E1FF', '#E5D4FF', '#FFD0E0', '#FFFDF9'];
export const STROKES = ['#221E2F', '#E8622C', '#0F8B8D', '#7B5CD6', '#D6336C', '#2F9E44', '#1C7ED6', 'transparent'];
