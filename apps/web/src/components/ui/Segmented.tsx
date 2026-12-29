import type { ReactNode } from 'react';
import { cn } from './cn';

export function Segmented<T extends string>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: { value: T; label: string; icon?: ReactNode; shortcut?: string }[]; label: string }) {
  return (
    <div role="tablist" aria-label={label} className="inline-flex items-center rounded-xl bg-ink/6 p-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          role="tab"
          type="button"
          aria-selected={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            'inline-flex h-8 items-center gap-1.5 rounded-[10px] px-3 text-[13px] font-medium transition-all [&_svg]:size-4',
            value === o.value ? 'bg-paper text-ink shadow-card' : 'text-muted hover:text-ink',
          )}
        >
          {o.icon}
          {o.label}
        </button>
      ))}
    </div>
  );
}
