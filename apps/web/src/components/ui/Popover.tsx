import { Popover as P } from 'radix-ui';
import type { ReactNode } from 'react';
import { cn } from './cn';

export const Popover = P.Root;
export const PopoverTrigger = P.Trigger;
export const PopoverClose = P.Close;

export function PopoverContent({ children, className, align = 'start', side = 'bottom' }: { children: ReactNode; className?: string; align?: 'start' | 'end' | 'center'; side?: 'top' | 'bottom' | 'left' | 'right' }) {
  return (
    <P.Portal>
      <P.Content
        align={align}
        side={side}
        sideOffset={6}
        className={cn('z-[60] rounded-xl border border-line bg-paper p-2 shadow-lift animate-pop-in focus:outline-none', className)}
      >
        {children}
      </P.Content>
    </P.Portal>
  );
}
