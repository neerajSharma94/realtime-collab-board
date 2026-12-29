import type { Activity } from '@corkloom/shared';
import { useQuery } from '@tanstack/react-query';
import { Activity as ActivityIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { useSearchParams } from 'react-router';
import { Avatar } from '../../components/ui/Avatar';
import { api, qk } from '../../lib/api';
import { useBoard } from '../../lib/collab/hooks';
import { timeAgo } from '../../lib/time';

const B = ({ children }: { children: ReactNode }) => <span className="font-semibold text-ink">{children}</span>;

function describe(a: Activity): ReactNode {
  const p = a.payload as Record<string, string>;
  switch (a.type) {
    case 'board.created':
      return <>created this board</>;
    case 'card.created':
      return (
        <>
          added <B>{p.title || 'a card'}</B> to {p.column}
        </>
      );
    case 'card.moved':
      return (
        <>
          moved <B>{p.title}</B> from {p.from} to <B>{p.to}</B>
        </>
      );
    case 'card.renamed':
      return (
        <>
          renamed <span className="line-through decoration-muted/60">{p.oldTitle}</span> to <B>{p.title}</B>
        </>
      );
    case 'card.deleted':
      return (
        <>
          deleted <B>{p.title}</B>
        </>
      );
    case 'column.created':
      return (
        <>
          added the column <B>{p.title}</B>
        </>
      );
    case 'column.deleted':
      return (
        <>
          deleted the column <B>{p.title}</B>
        </>
      );
    case 'comment.created':
      return (
        <>
          commented on <B>{p.title}</B>: <span className="text-muted">“{p.preview}”</span>
        </>
      );
    case 'version.created':
      return (
        <>
          saved version <B>{p.name}</B>
        </>
      );
    case 'version.restored':
      return (
        <>
          restored version <B>{p.name}</B>
        </>
      );
    case 'member.added':
      return <>added a member</>;
  }
}

export function ActivityPanel() {
  const { boardId } = useBoard();
  const [, setParams] = useSearchParams();
  const { data, isPending } = useQuery({ queryKey: qk.activity(boardId), queryFn: () => api.activity(boardId), refetchInterval: 5000 });
  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-2 border-b border-line py-3 pl-4 pr-11">
        <ActivityIcon className="size-4 text-thread" />
        <h2 className="font-display text-[15px] font-semibold">Activity</h2>
        <span className="ml-auto text-[11px] text-muted">Updates live</span>
      </div>
      <ol className="flex-1 space-y-0.5 overflow-y-auto p-2 scroll-thin" data-testid="activity-feed">
        {isPending && <li className="p-4 text-sm text-muted">Loading…</li>}
        {data?.items.length === 0 && <li className="p-4 text-sm text-muted">No activity yet.</li>}
        {data?.items.map((a) => {
          const cardId = (a.payload as { cardId?: string }).cardId;
          return (
            <li key={a.id}>
              <button
                type="button"
                disabled={!cardId || a.type === 'card.deleted'}
                onClick={() =>
                  cardId &&
                  setParams((prev) => {
                    prev.set('card', cardId);
                    return prev;
                  })
                }
                className="flex w-full gap-3 rounded-lg px-2 py-2 text-left enabled:hover:bg-ink/4"
              >
                <Avatar name={a.actor.name} color={a.actor.color} size={26} />
                <span className="min-w-0 flex-1 text-[13px] leading-snug text-ink-soft">
                  <span className="font-semibold text-ink">{a.actor.name.split(' ')[0]}</span> {describe(a)}
                  <span className="mt-0.5 block text-[11px] text-muted/80">{timeAgo(a.createdAt)}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
