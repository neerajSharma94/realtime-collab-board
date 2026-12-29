import type { Notification, StreamEvent } from '@corkloom/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { useNavigate } from 'react-router';
import { toast } from 'sonner';
import { qk } from '../../lib/api';

export function describeNotification(n: Notification): string {
  if (n.type === 'mention') return `${n.actor.name} mentioned you`;
  if (n.type === 'comment') return `${n.actor.name} commented on your card`;
  return `${n.actor.name} ${n.preview}`;
}

/** Subscribe to server-sent notifications and surface them as toasts. */
export function useNotificationStream(): void {
  const qc = useQueryClient();
  const navigate = useNavigate();
  useEffect(() => {
    const source = new EventSource('/api/stream');
    source.onmessage = (msg) => {
      const event = JSON.parse(msg.data as string) as StreamEvent;
      if (event.type !== 'notification') return;
      const n = event.notification;
      qc.setQueryData<{ items: Notification[]; unread: number }>(qk.notifications, (prev) =>
        prev ? { items: [n, ...prev.items.filter((i) => i.id !== n.id)].slice(0, 30), unread: prev.unread + 1 } : prev,
      );
      void qc.invalidateQueries({ queryKey: qk.notifications });
      if (n.type === 'member_added') void qc.invalidateQueries({ queryKey: qk.workspaces });
      toast(describeNotification(n), {
        description: n.type === 'member_added' ? undefined : n.preview,
        action:
          n.boardId && n.cardId
            ? { label: 'Open', onClick: () => navigate(`/b/${n.boardId}?card=${n.cardId}`) }
            : undefined,
      });
    };
    return () => source.close();
  }, [qc, navigate]);
}
