import { canEdit } from '@corkloom/shared';
import { useQuery } from '@tanstack/react-query';
import { Plus, UserPlus } from 'lucide-react';
import { useState } from 'react';
import { useParams } from 'react-router';
import { AppShell } from '../components/AppShell';
import { Avatar } from '../components/ui/Avatar';
import { RoleBadge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { BoardCard } from '../features/boards/BoardCard';
import { CreateBoardDialog } from '../features/boards/CreateBoardDialog';
import { MembersDialog } from '../features/members/MembersDialog';
import { api, qk } from '../lib/api';
import { NotFoundPage } from './NotFoundPage';

export function WorkspacePage() {
  const { workspaceId = '' } = useParams();
  const [creating, setCreating] = useState(false);
  const [sharing, setSharing] = useState(false);
  const workspaces = useQuery({ queryKey: qk.workspaces, queryFn: api.workspaces });
  const boards = useQuery({ queryKey: qk.boards(workspaceId), queryFn: () => api.boards(workspaceId), refetchInterval: 20_000 });
  const members = useQuery({ queryKey: qk.members(workspaceId), queryFn: () => api.members(workspaceId) });
  const ws = workspaces.data?.workspaces.find((w) => w.id === workspaceId);
  if (workspaces.data && !ws) return <NotFoundPage />;

  return (
    <AppShell
      title={
        <span className="flex items-center gap-2">
          <span className="truncate font-display text-lg font-semibold">{ws?.name ?? '…'}</span>
          {ws && <RoleBadge role={ws.role} />}
        </span>
      }
      actions={
        <>
          <Button onClick={() => setSharing(true)} className="hidden sm:inline-flex">
            <UserPlus className="size-4" /> Share
          </Button>
          {ws && canEdit(ws.role) && (
            <Button variant="primary" onClick={() => setCreating(true)}>
              <Plus className="size-4" /> New board
            </Button>
          )}
        </>
      }
    >
      <div className="mx-auto grid max-w-6xl gap-8 px-4 py-8 sm:px-8 lg:grid-cols-[1fr_260px]">
        <section>
          <h2 className="mb-4 font-display text-lg font-semibold">Boards</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            {boards.data?.boards.map((b) => <BoardCard key={b.id} board={b} />)}
            {boards.data?.boards.length === 0 && <p className="text-sm text-muted">No boards in this workspace yet.</p>}
          </div>
        </section>
        <aside>
          <div className="rounded-panel border border-line bg-paper p-4 shadow-card">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-display text-[15px] font-semibold">Members</h2>
              <button type="button" className="text-xs font-semibold text-thread-deep hover:underline" onClick={() => setSharing(true)}>
                Manage
              </button>
            </div>
            <ul className="space-y-2.5">
              {members.data?.members.map((m) => (
                <li key={m.userId} className="flex items-center gap-2.5">
                  <Avatar name={m.name} color={m.color} size={28} />
                  <span className="min-w-0 flex-1 truncate text-[13px] font-medium">{m.name}</span>
                  <RoleBadge role={m.role} />
                </li>
              ))}
            </ul>
          </div>
        </aside>
      </div>
      <CreateBoardDialog open={creating} onOpenChange={setCreating} workspaceId={workspaceId} />
      {ws && <MembersDialog open={sharing} onOpenChange={setSharing} workspaceId={workspaceId} myRole={ws.role} />}
    </AppShell>
  );
}
