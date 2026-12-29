import type { ReactNode } from 'react';
import { cn } from './cn';

export function Kbd({ children, dark }: { children: ReactNode; dark?: boolean }) {
  return (
    <kbd
      className={cn(
        'inline-flex h-5 min-w-5 items-center justify-center rounded-md px-1 font-mono text-[10.5px] font-medium',
        dark ? 'bg-white/12 text-linen/80' : 'border border-line bg-paper text-muted',
      )}
    >
      {children}
    </kbd>
  );
}
