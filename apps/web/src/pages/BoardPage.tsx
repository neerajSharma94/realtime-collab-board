import { canEdit as roleCanEdit, exportBoard } from '@corkloom/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity as ActivityIcon,
  ArrowLeft,
  Download,
  FileJson,
  History,
  Image,
  Keyboard,
  LayoutGrid,
  MoreHorizontal,
  PenTool,
  Redo2,
  Search,
  Undo2,
  UserPlus,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { toast } from 'sonner';
import { Button } from '../components/ui/Button';
import { Dialog } from '../components/ui/Dialog';
import { IconButton } from '../components/ui/IconButton';
import { Kbd } from '../components/ui/Kbd';
import { LogoMark } from '../components/ui/Logo';
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from '../components/ui/Menu';
import { Segmented } from '../components/ui/Segmented';
import { cn } from '../components/ui/cn';
import { ActivityPanel } from '../features/activity/ActivityPanel';
import { openCommandPalette, useRegisterCommands } from '../features/command/CommandPalette';
import { HistoryPanel } from '../features/history/HistoryPanel';
import { CardDialogHost } from '../features/kanban/CardDialog';
import { KanbanView } from '../features/kanban/KanbanView';
import { MembersDialog } from '../features/members/MembersDialog';
import { NotificationBell } from '../features/notifications/NotificationBell';
import { ConnectionStatus } from '../features/presence/ConnectionStatus';
import { PresenceBar } from '../features/presence/PresenceBar';
import { WhiteboardView } from '../features/whiteboard/WhiteboardView';
import { downloadBlob, whiteboardToPng } from '../features/whiteboard/exportPng';
import { ApiError, api, qk } from '../lib/api';
import { FullScreenSpinner, useCurrentUser } from '../lib/auth';
import { BoardContext, type BoardContextValue, useBoardSession, useDocVersion, useRemotePeers, useSessionSnapshot } from '../lib/collab/hooks';
import type { BoardSession } from '../lib/collab/session';
import { NotFoundPage } from './NotFoundPage';

type View = 'kanban' | 'whiteboard';
type Panel = 'activity' | 'history' | null;

export function BoardPage() {
  const { boardId = '' } = useParams();
  const user = useCurrentUser();
  const board = useQuery({ queryKey: qk.board(boardId), queryFn: () => api.board(boardId), retry: (n, e) => !(e instanceof ApiError && e.status === 404) && n < 2 });
  const me = useMemo(() => ({ id: user.id, name: user.name, color: user.color }), [user.id, user.name, user.color]);
  const session = useBoardSession(boardId, me);

  if (board.error instanceof ApiError && board.error.status === 404) return <NotFoundPage message="This board doesn’t exist or you don’t have access to it." />;
  if (!board.data || !session) return <FullScreenSpinner />;
  return <BoardScreen key={boardId} session={session} boardId={boardId} />;
}

function BoardScreen({ session, boardId }: { session: BoardSession; boardId: string }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const user = useCurrentUser();
  const { data } = useQuery({ queryKey: qk.board(boardId), queryFn: () => api.board(boardId) });
  const board = data!.board;
  const canEdit = roleCanEdit(board.role);
  const [params, setParams] = useSearchParams();
  const view: View = params.get('view') === 'whiteboard' ? 'whiteboard' : 'kanban';
  const [panel, setPanel] = useState<Panel>(null);
  const [following, setFollowing] = useState<number | null>(null);
  const [sharing, setSharing] = useState(false);
  const [shortcuts, setShortcuts] = useState(false);
  const snap = useSessionSnapshot(session);
  const peers = useRemotePeers(session.awareness);
  useDocVersion(session.doc);

  const setView = useCallback(
    (v: View) =>
      setParams((p) => {
        if (v === 'kanban') p.delete('view');
        else p.set('view', v);
        return p;
      }),
    [setParams],
  );

  useEffect(() => {
    session.setPresence({ view });
  }, [view, session]);

  // Follow the leader across views.
  useEffect(() => {
    if (following === null) return;
    const leader = peers.find((p) => p.clientId === following);
    if (!leader) {
      setFollowing(null);
      return;
    }
    if (leader.state.view && leader.state.view !== view) setView(leader.state.view);
  }, [peers, following, view, setView]);

  // Server-initiated disconnects: role changed or board deleted.
  useEffect(() => {
    if (snap.closeCode === 4003) {
      void qc.invalidateQueries({ queryKey: qk.board(boardId) });
      toast('Your access to this board changed', { description: 'Permissions were refreshed.' });
    }
    if (snap.closeCode === 4004) {
      toast.error('This board was deleted');
      navigate('/');
    }
  }, [snap.closeCode, qc, boardId, navigate]);

  // Viewers never write; make sure the undo manager can't either.
  const undo = () => canEdit && session.undo.undo();
  const redo = () => canEdit && session.undo.redo();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName))) return;
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if (mod && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        redo();
      } else if (!mod && e.key === '?') setShortcuts(true);
      else if (e.altKey && e.key === '1') setView('kanban');
      else if (e.altKey && e.key === '2') setView('whiteboard');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const rename = useMutation({
    mutationFn: (name: string) => api.updateBoard(boardId, { name }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: qk.board(boardId) });
      void qc.invalidateQueries({ queryKey: qk.allBoards });
    },
  });

  const exportJson = () => {
    const blob = new Blob([JSON.stringify(exportBoard(session.doc, board.name), null, 2)], { type: 'application/json' });
    downloadBlob(blob, `${slug(board.name)}.corkloom.json`);
  };
  const exportPng = async () => {
    const blob = await whiteboardToPng(session.doc);
    if (!blob) return toast('The whiteboard is empty');
    downloadBlob(blob, `${slug(board.name)}-whiteboard.png`);
  };

  useRegisterCommands('board', [
    { id: 'view-kanban', group: 'Board', label: 'Switch to kanban', icon: <LayoutGrid />, shortcut: '⌥1', run: () => setView('kanban') },
    { id: 'view-wb', group: 'Board', label: 'Switch to whiteboard', icon: <PenTool />, shortcut: '⌥2', run: () => setView('whiteboard') },
    { id: 'activity', group: 'Board', label: 'Show activity', icon: <ActivityIcon />, run: () => setPanel('activity') },
    { id: 'history', group: 'Board', label: 'Version history', icon: <History />, run: () => setPanel('history') },
    ...(canEdit
      ? [
          { id: 'undo', group: 'Board', label: 'Undo', icon: <Undo2 />, shortcut: '⌘Z', run: undo },
          { id: 'redo', group: 'Board', label: 'Redo', icon: <Redo2 />, shortcut: '⇧⌘Z', run: redo },
        ]
      : []),
    { id: 'export-json', group: 'Board', label: 'Export board as JSON', icon: <FileJson />, run: exportJson },
    { id: 'export-png', group: 'Board', label: 'Export whiteboard as PNG', icon: <Image />, run: () => void exportPng() },
    { id: 'share', group: 'Board', label: 'Share / manage members', icon: <UserPlus />, run: () => setSharing(true) },
    { id: 'shortcuts', group: 'Board', label: 'Keyboard shortcuts', icon: <Keyboard />, shortcut: '?', run: () => setShortcuts(true) },
    ...peers
      .filter((p, i, all) => all.findIndex((q) => q.state.user.id === p.state.user.id) === i)
      .map((p) => ({ id: `follow-${p.clientId}`, group: 'People', label: `Follow ${p.state.user.name}`, run: () => setFollowing(p.clientId) })),
  ]);

  const ctx: BoardContextValue = useMemo(
    () => ({ session, boardId, canEdit, me: { id: user.id, name: user.name, color: user.color }, following, setFollowing }),
    [session, boardId, canEdit, user.id, user.name, user.color, following],
  );

  const ready = snap.ready || snap.synced;

  return (
    <BoardContext value={ctx}>
      <div className="flex h-full flex-col">
        <header className="z-20 flex h-14 shrink-0 items-center gap-2 border-b border-line bg-paper px-2 sm:px-3">
          <Link to={`/w/${board.workspaceId}`} className="flex items-center gap-1.5 rounded-lg p-1.5 text-muted hover:bg-ink/5 hover:text-ink" aria-label={`Back to ${board.workspaceName}`}>
            <ArrowLeft className="size-4 sm:hidden" />
            <LogoMark size={26} className="max-sm:hidden" />
          </Link>
          <div className="min-w-0">
            <div className="hidden text-[11px] font-medium leading-none text-muted sm:block">{board.workspaceName}</div>
            <BoardName name={board.name} canEdit={canEdit} onRename={(n) => rename.mutate(n)} />
          </div>
          <div className="mx-auto max-md:hidden">
            <Segmented
              label="Board view"
              value={view}
              onChange={setView}
              options={[
                { value: 'kanban', label: 'Kanban', icon: <LayoutGrid /> },
                { value: 'whiteboard', label: 'Whiteboard', icon: <PenTool /> },
              ]}
            />
          </div>
          <div className="ml-auto flex items-center gap-1 md:ml-0">
            <div className="mr-1 max-sm:hidden">
              <PresenceBar />
            </div>
            <ConnectionStatus />
            <span className="mx-1 h-6 w-px bg-line max-sm:hidden" />
            {canEdit && (
              <div className="flex max-sm:hidden">
                <IconButton label="Undo" shortcut="⌘Z" onClick={undo}>
                  <Undo2 />
                </IconButton>
                <IconButton label="Redo" shortcut="⇧⌘Z" onClick={redo}>
                  <Redo2 />
                </IconButton>
              </div>
            )}
            <IconButton label="Activity" active={panel === 'activity'} onClick={() => setPanel(panel === 'activity' ? null : 'activity')} className="max-sm:hidden">
              <ActivityIcon />
            </IconButton>
            <IconButton label="Version history" active={panel === 'history'} onClick={() => setPanel(panel === 'history' ? null : 'history')} className="max-sm:hidden">
              <History />
            </IconButton>
            <NotificationBell />
            <Button size="sm" variant="primary" className="ml-1 max-lg:hidden" onClick={() => setSharing(true)}>
              <UserPlus className="size-3.5" /> Share
            </Button>
            <Menu>
              <MenuTrigger asChild>
                <IconButton label="More">
                  <MoreHorizontal />
                </IconButton>
              </MenuTrigger>
              <MenuContent>
                <MenuItem icon={<Search />} shortcut="⌘K" onSelect={() => openCommandPalette()}>
                  Command palette
                </MenuItem>
                <MenuItem icon={<ActivityIcon />} onSelect={() => setPanel('activity')}>
                  Activity
                </MenuItem>
                <MenuItem icon={<History />} onSelect={() => setPanel('history')}>
                  Version history
                </MenuItem>
                <MenuItem icon={<UserPlus />} onSelect={() => setSharing(true)}>
                  Share
                </MenuItem>
                <MenuSeparator />
                <MenuItem icon={<FileJson />} onSelect={exportJson}>
                  Export as JSON
                </MenuItem>
                <MenuItem icon={<Download />} onSelect={() => void exportPng()}>
                  Export whiteboard PNG
                </MenuItem>
                <MenuSeparator />
                <MenuItem icon={<Keyboard />} shortcut="?" onSelect={() => setShortcuts(true)}>
                  Keyboard shortcuts
                </MenuItem>
              </MenuContent>
            </Menu>
          </div>
        </header>
        {!canEdit && (
          <div className="flex items-center justify-center gap-2 bg-night px-3 py-1.5 text-center text-xs font-medium text-linen/85" role="status">
            You’re viewing this board read-only. You’ll still see every change live.
          </div>
        )}
        <div className="flex border-b border-line bg-paper px-3 py-1.5 md:hidden">
          <Segmented
            label="Board view"
            value={view}
            onChange={setView}
            options={[
              { value: 'kanban', label: 'Kanban', icon: <LayoutGrid /> },
              { value: 'whiteboard', label: 'Whiteboard', icon: <PenTool /> },
            ]}
          />
        </div>
        <div className="relative flex min-h-0 flex-1">
          <main className="relative min-w-0 flex-1">
            {!ready ? (
              <FullScreenSpinner />
            ) : (
              <>
                <div className={cn('absolute inset-0', view !== 'kanban' && 'invisible')} aria-hidden={view !== 'kanban'}>
                  <KanbanView />
                </div>
                <div className={cn('absolute inset-0', view !== 'whiteboard' && 'invisible')} aria-hidden={view !== 'whiteboard'}>
                  <WhiteboardView active={view === 'whiteboard'} />
                </div>
              </>
            )}
          </main>
          {panel && (
            <aside className="absolute inset-y-0 right-0 z-30 flex w-[340px] max-w-full flex-col border-l border-line bg-paper shadow-lift animate-slide-in lg:relative lg:shadow-none">
              <button type="button" aria-label="Close panel" onClick={() => setPanel(null)} className="absolute right-2 top-2.5 z-10 rounded-lg p-1.5 text-muted hover:bg-ink/5 hover:text-ink">
                <X className="size-4" />
              </button>
              {panel === 'activity' ? <ActivityPanel /> : <HistoryPanel />}
            </aside>
          )}
        </div>
      </div>
      <CardDialogHost />
      <MembersDialog open={sharing} onOpenChange={setSharing} workspaceId={board.workspaceId} myRole={board.role} />
      <ShortcutsDialog open={shortcuts} onOpenChange={setShortcuts} />
    </BoardContext>
  );
}

function BoardName({ name, canEdit, onRename }: { name: string; canEdit: boolean; onRename: (n: string) => void }) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(name);
  useEffect(() => setValue(name), [name]);
  if (!editing || !canEdit) {
    return (
      <h1 className="truncate font-display text-[15px] font-semibold leading-tight" onDoubleClick={() => canEdit && setEditing(true)} title={canEdit ? 'Double-click to rename' : undefined}>
        {name}
      </h1>
    );
  }
  const commit = () => {
    setEditing(false);
    if (value.trim() && value.trim() !== name) onRename(value.trim());
  };
  return (
    <input
      autoFocus
      aria-label="Board name"
      value={value}
      onChange={(e) => setValue(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') commit();
        if (e.key === 'Escape') setEditing(false);
      }}
      className="w-56 rounded-md border border-thread bg-paper px-1.5 font-display text-[15px] font-semibold focus:outline-none"
    />
  );
}

const SHORTCUTS: [string, string][] = [
  ['⌘K', 'Command palette'],
  ['⌘Z / ⇧⌘Z', 'Undo / redo (your changes only)'],
  ['⌥1 / ⌥2', 'Kanban / whiteboard'],
  ['Space, arrows', 'Pick up and move a card (kanban)'],
  ['Enter', 'Open card / edit shape text'],
  ['V H S R O D A P T E', 'Select, pan, sticky, rect, ellipse, diamond, connector, pen, text, eraser'],
  ['Space + drag', 'Pan the canvas'],
  ['⌘ + scroll', 'Zoom at the pointer'],
  ['⇧1 / 0', 'Zoom to fit / 100%'],
  ['⌘D / ⌫', 'Duplicate / delete selection'],
  ['[ / ]', 'Send to back / bring to front'],
];

function ShortcutsDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Keyboard shortcuts">
      <dl className="grid gap-2 px-6 pb-6 pt-4 text-sm">
        {SHORTCUTS.map(([k, v]) => (
          <div key={k} className="flex items-start justify-between gap-4">
            <dd className="text-ink-soft">{v}</dd>
            <dt className="flex shrink-0 gap-1">
              {k.split(' / ').map((part) => (
                <Kbd key={part}>{part}</Kbd>
              ))}
            </dt>
          </div>
        ))}
      </dl>
    </Dialog>
  );
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'board';
