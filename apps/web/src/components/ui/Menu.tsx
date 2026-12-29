import { DropdownMenu as M } from 'radix-ui';
import type { ReactNode } from 'react';
import { cn } from './cn';

export const Menu = M.Root;
export const MenuTrigger = M.Trigger;

export function MenuContent({ children, align = 'end', className }: { children: ReactNode; align?: 'start' | 'end' | 'center'; className?: string }) {
  return (
    <M.Portal>
      <M.Content
        align={align}
        sideOffset={6}
        className={cn('z-[60] min-w-48 rounded-xl border border-line bg-paper p-1 shadow-lift animate-pop-in', className)}
      >
        {children}
      </M.Content>
    </M.Portal>
  );
}

export function MenuItem({ children, onSelect, danger, icon, shortcut, disabled }: { children: ReactNode; onSelect?: () => void; danger?: boolean; icon?: ReactNode; shortcut?: string; disabled?: boolean }) {
  return (
    <M.Item
      disabled={disabled}
      onSelect={onSelect}
      className={cn(
        'flex cursor-default select-none items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-sm outline-none data-[disabled]:opacity-45 [&_svg]:size-4 [&_svg]:shrink-0',
        danger ? 'text-danger data-[highlighted]:bg-danger/8' : 'text-ink data-[highlighted]:bg-ink/5',
      )}
    >
      {icon && <span className={danger ? 'text-danger' : 'text-muted'}>{icon}</span>}
      <span className="flex-1">{children}</span>
      {shortcut && <span className="font-mono text-[11px] text-muted">{shortcut}</span>}
    </M.Item>
  );
}

export const MenuSeparator = () => <M.Separator className="my-1 h-px bg-line" />;
export const MenuLabel = ({ children }: { children: ReactNode }) => (
  <M.Label className="px-2.5 pb-1 pt-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted">{children}</M.Label>
);
