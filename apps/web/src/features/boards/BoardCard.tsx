import type { Board, TemplateId } from '@corkloom/shared';
import { Link } from 'react-router';
import { RoleBadge } from '../../components/ui/Badge';
import { timeAgo } from '../../lib/time';
import { TemplatePreview } from './TemplatePreview';

export function BoardCard({ board, showWorkspace }: { board: Board; showWorkspace?: boolean }) {
  return (
    <Link
      to={`/b/${board.id}`}
      className="group block overflow-hidden rounded-panel border border-line bg-paper shadow-card transition hover:-translate-y-0.5 hover:border-line-strong hover:shadow-lift"
    >
      <div className="relative aspect-[200/96] overflow-hidden border-b border-line">
        <TemplatePreview id={(board.template as TemplateId) ?? 'blank'} />
        {board.onlineCount > 0 && (
          <span className="absolute left-2.5 top-2.5 inline-flex items-center gap-1.5 rounded-full bg-paper/95 px-2 py-0.5 text-[11px] font-semibold text-success shadow-card">
            <span className="size-1.5 animate-pulse rounded-full bg-success" /> {board.onlineCount} online
          </span>
        )}
      </div>
      <div className="p-4">
        <div className="flex items-start justify-between gap-2">
          <h3 className="truncate font-display text-[15px] font-semibold text-ink group-hover:text-thread-deep">{board.name}</h3>
          <RoleBadge role={board.role} />
        </div>
        {board.description && <p className="mt-1 line-clamp-1 text-[13px] text-muted">{board.description}</p>}
        <p className="mt-2 text-[11.5px] text-muted/80">
          {showWorkspace && `${board.workspaceName} · `}Updated {timeAgo(board.updatedAt)}
        </p>
      </div>
    </Link>
  );
}
