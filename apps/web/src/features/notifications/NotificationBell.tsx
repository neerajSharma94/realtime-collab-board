import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AtSign, Bell, CheckCheck, MessageSquare, UserPlus } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { Avatar } from '../../components/ui/Avatar';
import { IconButton } from '../../components/ui/IconButton';
import { Popover, PopoverContent, PopoverTrigger } from '../../components/ui/Popover';
import { cn } from '../../components/ui/cn';
import { api, qk } from '../../lib/api';
import { timeAgo } from '../../lib/time';
import { describeNotification } from './useNotificationStream';

export function NotificationBell({ tone = 'light' }: { tone?: 'light' | 'dark' }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const { data } = useQuery({ queryKey: qk.notifications, queryFn: api.notifications, refetchInterval: 60_000 });
  const readAll = useMutation({
    mutationFn: api.readAllNotifications,
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.notifications }),
  });
  const unread = data?.unread ?? 0;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <span className="relative">
          <IconButton label={unread ? `Notifications (${unread} unread)` : 'Notifications'} tone={tone}>
            <Bell />
          </IconButton>
          {unread > 0 && (
            <span className="pointer-events-none absolute right-1 top-1 grid min-w-4 place-items-center rounded-full bg-thread px-1 text-[10px] font-bold leading-4 text-white ring-2 ring-paper">
              {unread > 9 ? '9+' : unread}
            </span>
          )}
        </span>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[360px] p-0">
        <div className="flex items-center justify-between border-b border-line px-4 py-3">
          <h2 className="font-display text-[15px] font-semibold">Notifications</h2>
          <button
            type="button"
            className="inline-flex items-center gap-1 text-xs font-medium text-muted hover:text-ink disabled:opacity-40"
            onClick={() => readAll.mutate()}
            disabled={unread === 0}
          >
            <CheckCheck className="size-3.5" /> Mark all read
          </button>
        </div>
        <ul className="max-h-[420px] overflow-y-auto scroll-thin py-1">
          {data?.items.length === 0 && <li className="px-4 py-10 text-center text-sm text-muted">You’re all caught up.</li>}
          {data?.items.map((n) => {
            const Icon = n.type === 'mention' ? AtSign : n.type === 'comment' ? MessageSquare : UserPlus;
            return (
              <li key={n.id}>
                <button
                  type="button"
                  onClick={() => {
                    if (!n.read) void api.readNotification(n.id).then(() => qc.invalidateQueries({ queryKey: qk.notifications }));
                    setOpen(false);
                    if (n.boardId) navigate(`/b/${n.boardId}${n.cardId ? `?card=${n.cardId}` : ''}`);
                  }}
                  className={cn('flex w-full gap-3 px-4 py-2.5 text-left hover:bg-ink/4', !n.read && 'bg-thread-soft/40')}
                >
                  <span className="relative">
                    <Avatar name={n.actor.name} color={n.actor.color} size={30} />
                    <span className="absolute -bottom-1 -right-1 grid size-4 place-items-center rounded-full bg-paper text-thread ring-1 ring-line">
                      <Icon className="size-2.5" />
                    </span>
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[13px] font-medium text-ink">{describeNotification(n)}</span>
                    {n.type !== 'member_added' && <span className="line-clamp-2 text-xs text-muted">{n.preview}</span>}
                    <span className="mt-0.5 block text-[11px] text-muted/80">
                      {n.boardName ? `${n.boardName} · ` : ''}
                      {timeAgo(n.createdAt)}
                    </span>
                  </span>
                  {!n.read && <span className="mt-1.5 size-2 shrink-0 rounded-full bg-thread" aria-label="unread" />}
                </button>
              </li>
            );
          })}
        </ul>
      </PopoverContent>
    </Popover>
  );
}
