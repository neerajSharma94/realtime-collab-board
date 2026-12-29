import { canEdit } from '@corkloom/shared';
import { useQuery } from '@tanstack/react-query';
import { ArrowUpRight, Plus, Users } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { AppShell } from '../components/AppShell';
import { RoleBadge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { BoardCard } from '../features/boards/BoardCard';
import { CreateBoardDialog } from '../features/boards/CreateBoardDialog';
import { api, qk } from '../lib/api';
import { useCurrentUser } from '../lib/auth';

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}

export function HomePage() {
  const user = useCurrentUser();
  const [creating, setCreating] = useState(false);
  const boards = useQuery({ queryKey: qk.allBoards, queryFn: api.allBoards, refetchInterval: 20_000 });
  const workspaces = useQuery({ queryKey: qk.workspaces, queryFn: api.workspaces });
  const anyEditable = workspaces.data?.workspaces.some((w) => canEdit(w.role));
  const online = boards.data?.boards.reduce((n, b) => n + b.onlineCount, 0) ?? 0;

  return (
    <AppShell
      title={<span className="font-display text-lg font-semibold">Home</span>}
      actions={
        anyEditable && (
          <Button variant="primary" onClick={() => setCreating(true)}>
            <Plus className="size-4" /> New board
          </Button>
        )
      }
    >
      <div className="mx-auto max-w-6xl px-4 py-8 sm:px-8">
        <section className="mb-10 flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-sm font-medium text-thread-deep">{greeting()},</p>
            <h1 className="font-display text-3xl font-bold tracking-tight sm:text-[34px]">{user.name.split(' ')[0]}</h1>
          </div>
          <div className="flex gap-3">
            <Stat label="Boards" value={boards.data?.boards.length ?? '–'} />
            <Stat label="Workspaces" value={workspaces.data?.workspaces.length ?? '–'} />
            <Stat label="Teammates online" value={online} live={online > 0} />
          </div>
        </section>

        <section>
          <div className="mb-4 flex items-center justify-between">
            <h2 className="font-display text-lg font-semibold">Recent boards</h2>
          </div>
          {boards.data?.boards.length === 0 ? (
            <div className="rounded-panel border border-dashed border-line-strong bg-paper/60 px-6 py-14 text-center">
              <h3 className="font-display text-lg font-semibold">No boards yet</h3>
              <p className="mt-1 text-sm text-muted">Create one from a template to get going.</p>
              {anyEditable && (
                <Button className="mt-4" variant="primary" onClick={() => setCreating(true)}>
                  <Plus className="size-4" /> New board
                </Button>
              )}
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {boards.data?.boards.map((b) => <BoardCard key={b.id} board={b} showWorkspace />)}
              {!boards.data && Array.from({ length: 3 }, (_, i) => <div key={i} className="h-56 animate-pulse rounded-panel bg-linen-deep" />)}
            </div>
          )}
        </section>

        <section className="mt-12">
          <h2 className="mb-4 font-display text-lg font-semibold">Workspaces</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            {workspaces.data?.workspaces.map((w) => (
              <Link
                key={w.id}
                to={`/w/${w.id}`}
                className="group flex items-center gap-4 rounded-panel border border-line bg-paper p-4 shadow-card transition hover:border-line-strong"
              >
                <span className="grid size-11 place-items-center rounded-xl bg-night font-display text-lg font-bold text-thread">{w.name[0]}</span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2">
                    <span className="truncate font-semibold">{w.name}</span>
                    <RoleBadge role={w.role} />
                  </span>
                  <span className="mt-0.5 flex items-center gap-3 text-xs text-muted">
                    <span>{w.boardCount} boards</span>
                    <span className="inline-flex items-center gap-1">
                      <Users className="size-3" /> {w.memberCount}
                    </span>
                  </span>
                </span>
                <ArrowUpRight className="size-4 text-muted transition group-hover:text-thread" />
              </Link>
            ))}
          </div>
        </section>
      </div>
      <CreateBoardDialog open={creating} onOpenChange={setCreating} />
    </AppShell>
  );
}

function Stat({ label, value, live }: { label: string; value: number | string; live?: boolean }) {
  return (
    <div className="min-w-28 rounded-xl border border-line bg-paper px-4 py-2.5 shadow-card">
      <div className="flex items-center gap-1.5 font-display text-2xl font-bold">
        {value}
        {live && <span className="size-2 animate-pulse rounded-full bg-success" />}
      </div>
      <div className="text-[11.5px] font-medium text-muted">{label}</div>
    </div>
  );
}
