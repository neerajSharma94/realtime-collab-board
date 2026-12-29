import { X } from 'lucide-react';
import { Dialog as D } from 'radix-ui';
import type { ReactNode } from 'react';
import { cn } from './cn';

export function Dialog({
  open,
  onOpenChange,
  title,
  description,
  children,
  className,
  hideTitle,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: ReactNode;
  children: ReactNode;
  className?: string;
  hideTitle?: boolean;
}) {
  return (
    <D.Root open={open} onOpenChange={onOpenChange}>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-50 bg-night/45 backdrop-blur-[2px] animate-fade-in" />
        <D.Content
          aria-describedby={description ? undefined : undefined}
          className={cn(
            'fixed left-1/2 top-[8vh] z-50 max-h-[84vh] w-[calc(100vw-24px)] max-w-lg -translate-x-1/2 overflow-y-auto rounded-panel border border-line bg-paper shadow-pop animate-pop-in scroll-thin focus:outline-none',
            className,
          )}
        >
          <div className={cn('flex items-start justify-between gap-4 px-6 pt-5', hideTitle && 'sr-only')}>
            <div>
              <D.Title className="font-display text-lg font-semibold text-ink">{title}</D.Title>
              {description ? <D.Description className="mt-1 text-sm text-muted">{description}</D.Description> : <D.Description className="sr-only">{title}</D.Description>}
            </div>
            <D.Close className="-mr-2 rounded-lg p-1.5 text-muted hover:bg-ink/5 hover:text-ink" aria-label="Close">
              <X className="size-4" />
            </D.Close>
          </div>
          {children}
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}
