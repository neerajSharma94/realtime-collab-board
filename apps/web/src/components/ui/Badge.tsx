import type { Role } from '@corkloom/shared';
import type { ReactNode } from 'react';
import { cn } from './cn';

export function Badge({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={cn('inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-semibold', className)}>{children}</span>;
}

const roleStyles: Record<Role, string> = {
  owner: 'bg-thread-soft text-thread-deep',
  editor: 'bg-lagoon-soft text-lagoon',
  viewer: 'bg-linen-deep text-ink-soft',
};

export function RoleBadge({ role }: { role: Role }) {
  return <Badge className={cn('capitalize', roleStyles[role])}>{role}</Badge>;
}
