import type { ShapeData } from '@corkloom/shared';
import { BringToFront, Copy, SendToBack, Trash2 } from 'lucide-react';
import { IconButton } from '../../components/ui/IconButton';
import { Popover, PopoverContent, PopoverTrigger } from '../../components/ui/Popover';
import { cn } from '../../components/ui/cn';
import { FILLS, STROKES } from './tools';

function Swatch({ color, active, onClick, label }: { color: string; active?: boolean; onClick: () => void; label: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className={cn('relative size-6 rounded-full border border-line-strong/70 ring-offset-2 ring-offset-paper transition hover:scale-110', active && 'ring-2 ring-thread')}
      style={{ background: color === 'transparent' ? 'repeating-conic-gradient(#e7dfd2 0 25%, #fffdf9 0 50%) 0 0 / 8px 8px' : color }}
    />
  );
}

export function StylePanel({
  shapes,
  onPatch,
  onDelete,
  onDuplicate,
  onFront,
  onBack,
}: {
  shapes: ShapeData[];
  onPatch: (patch: Partial<ShapeData>) => void;
  onDelete: () => void;
  onDuplicate: () => void;
  onFront: () => void;
  onBack: () => void;
}) {
  const first = shapes[0];
  if (!first) return null;
  const hasFill = shapes.some((s) => ['sticky', 'rect', 'ellipse', 'diamond'].includes(s.type));
  const hasText = shapes.some((s) => ['sticky', 'rect', 'ellipse', 'diamond', 'text'].includes(s.type));
  const hasStroke = shapes.some((s) => s.type !== 'sticky');
  const fills = first.type === 'sticky' ? FILLS.filter((f) => f !== 'transparent') : FILLS;

  return (
    <div className="absolute left-1/2 top-3 z-10 flex -translate-x-1/2 items-center gap-1 rounded-2xl border border-line bg-paper/95 p-1.5 shadow-lift backdrop-blur" role="toolbar" aria-label="Shape style">
      {hasFill && (
        <Popover>
          <PopoverTrigger asChild>
            <button type="button" className="flex h-9 items-center gap-2 rounded-[10px] px-2 text-xs font-medium text-ink-soft hover:bg-ink/5" aria-label="Fill colour">
              <span className="size-5 rounded-full border border-line-strong" style={{ background: first.fill === 'transparent' ? '#fff' : first.fill }} /> Fill
            </button>
          </PopoverTrigger>
          <PopoverContent className="grid grid-cols-4 gap-2 p-3" align="center">
            {fills.map((c) => (
              <Swatch key={c} color={c} label={`Fill ${c}`} active={first.fill === c} onClick={() => onPatch({ fill: c })} />
            ))}
          </PopoverContent>
        </Popover>
      )}
      {hasStroke && (
        <Popover>
          <PopoverTrigger asChild>
            <button type="button" className="flex h-9 items-center gap-2 rounded-[10px] px-2 text-xs font-medium text-ink-soft hover:bg-ink/5" aria-label="Stroke colour">
              <span className="size-5 rounded-full border-[3px]" style={{ borderColor: first.stroke === 'transparent' ? '#e7dfd2' : first.stroke }} /> Stroke
            </button>
          </PopoverTrigger>
          <PopoverContent className="space-y-3 p-3" align="center">
            <div className="grid grid-cols-4 gap-2">
              {STROKES.map((c) => (
                <Swatch key={c} color={c} label={`Stroke ${c}`} active={first.stroke === c} onClick={() => onPatch({ stroke: c })} />
              ))}
            </div>
            <div className="flex gap-1">
              {[1.5, 2.5, 4, 7].map((w) => (
                <button
                  key={w}
                  type="button"
                  aria-label={`Stroke width ${w}`}
                  onClick={() => onPatch({ strokeWidth: w })}
                  className={cn('grid h-8 flex-1 place-items-center rounded-lg hover:bg-ink/5', first.strokeWidth === w && 'bg-ink/8')}
                >
                  <span className="w-6 rounded-full bg-ink" style={{ height: Math.max(1.5, w * 0.8) }} />
                </button>
              ))}
            </div>
          </PopoverContent>
        </Popover>
      )}
      {hasText && (
        <div className="flex items-center rounded-[10px] bg-ink/4 p-0.5" role="group" aria-label="Font size">
          {[
            [14, 'S'],
            [18, 'M'],
            [24, 'L'],
            [34, 'XL'],
          ].map(([size, label]) => (
            <button
              key={label}
              type="button"
              aria-label={`Font size ${label}`}
              onClick={() => onPatch({ fontSize: size as number })}
              className={cn('h-8 min-w-8 rounded-lg px-1.5 text-xs font-semibold text-ink-soft', first.fontSize === size && 'bg-paper text-ink shadow-card')}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      <span className="mx-0.5 h-6 w-px bg-line" />
      <IconButton label="Bring to front" shortcut="]" onClick={onFront}>
        <BringToFront />
      </IconButton>
      <IconButton label="Send to back" shortcut="[" onClick={onBack}>
        <SendToBack />
      </IconButton>
      <IconButton label="Duplicate" shortcut="⌘D" onClick={onDuplicate}>
        <Copy />
      </IconButton>
      <IconButton label="Delete" shortcut="⌫" onClick={onDelete} className="hover:bg-danger/8 hover:text-danger">
        <Trash2 />
      </IconButton>
    </div>
  );
}
