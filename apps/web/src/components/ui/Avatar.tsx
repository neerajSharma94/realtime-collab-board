import { initials } from '@corkloom/shared';
import { cn } from './cn';

export function Avatar({ name, color, size = 28, ring, className, title }: { name: string; color: string; size?: number; ring?: boolean; className?: string; title?: string }) {
  return (
    <span
      title={title ?? name}
      className={cn('inline-flex shrink-0 select-none items-center justify-center rounded-full font-semibold text-white', ring && 'ring-2 ring-paper', className)}
      style={{ width: size, height: size, background: color, fontSize: Math.max(9, Math.round(size * 0.38)) }}
    >
      {initials(name)}
    </span>
  );
}

export function AvatarStack({ people, max = 4, size = 24 }: { people: { id: string; name: string; color: string }[]; max?: number; size?: number }) {
  const shown = people.slice(0, max);
  const extra = people.length - shown.length;
  return (
    <span className="flex -space-x-1.5">
      {shown.map((p) => (
        <Avatar key={p.id} name={p.name} color={p.color} size={size} ring />
      ))}
      {extra > 0 && (
        <span className="inline-flex items-center justify-center rounded-full bg-linen-deep text-[10px] font-semibold text-ink-soft ring-2 ring-paper" style={{ width: size, height: size }}>
          +{extra}
        </span>
      )}
    </span>
  );
}
