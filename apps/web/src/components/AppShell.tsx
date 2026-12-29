import { useQuery } from '@tanstack/react-query';
import { ChevronsUpDown, Home, LayoutGrid, LogOut, Menu as MenuIcon, Plus, Search, X } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { NavLink, useParams } from 'react-router';
import { CreateWorkspaceDialog } from '../features/boards/CreateWorkspaceDialog';
import { openCommandPalette } from '../features/command/CommandPalette';
import { NotificationBell } from '../features/notifications/NotificationBell';
import { api, qk } from '../lib/api';
import { useCurrentUser, useSignOut } from '../lib/auth';
import { Avatar } from './ui/Avatar';
import { Kbd } from './ui/Kbd';
import { Logo } from './ui/Logo';
import { Menu, MenuContent, MenuItem, MenuLabel, MenuSeparator, MenuTrigger } from './ui/Menu';
import { cn } from './ui/cn';

function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const user = useCurrentUser();
  const signOut = useSignOut();
  const { workspaceId } = useParams();
  const [creating, setCreating] = useState(false);
  const workspaces = useQuery({ queryKey: qk.workspaces, queryFn: api.workspaces });
  const boards = useQuery({ queryKey: qk.allBoards, queryFn: api.allBoards });

  const link = ({ isActive }: { isActive: boolean }) =>
    cn(
      'flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-[13.5px] font-medium transition-colors [&_svg]:size-4',
      isActive ? 'bg-white/10 text-linen' : 'text-linen/65 hover:bg-white/6 hover:text-linen',
    );

  return (
    <div className="weave-bg flex h-full w-64 flex-col text-linen">
      <div className="flex h-16 items-center px-5">
        <Logo light />
      </div>
      <div className="px-3">
        <button
          type="button"
          onClick={() => openCommandPalette()}
          className="flex w-full items-center gap-2 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1.5 text-[13px] text-linen/60 hover:bg-white/8 hover:text-linen/80"
        >
          <Search className="size-4" />
          <span className="flex-1 text-left">Search or jump to…</span>
          <Kbd dark>⌘K</Kbd>
        </button>
      </div>
      <nav className="mt-4 flex-1 space-y-5 overflow-y-auto px-3 pb-4 scroll-thin" aria-label="Workspaces">
        <NavLink to="/" end className={link} onClick={onNavigate}>
          <Home /> Home
        </NavLink>
        {workspaces.data?.workspaces.map((w) => (
          <div key={w.id}>
            <NavLink
              to={`/w/${w.id}`}
              className={({ isActive }) =>
                cn(
                  'group flex items-center justify-between rounded-md px-2.5 py-1 text-[11px] font-semibold uppercase tracking-[0.08em]',
                  isActive || workspaceId === w.id ? 'text-thread' : 'text-linen/45 hover:text-linen/75',
                )
              }
              onClick={onNavigate}
            >
              {w.name}
              <span className="font-mono text-[10px] font-normal tracking-normal text-linen/35">{w.boardCount}</span>
            </NavLink>
            <div className="mt-1 space-y-0.5">
              {boards.data?.boards
                .filter((b) => b.workspaceId === w.id)
                .map((b) => (
                  <NavLink key={b.id} to={`/b/${b.id}`} className={link} onClick={onNavigate}>
                    <LayoutGrid className="opacity-70" />
                    <span className="truncate">{b.name}</span>
                    {b.onlineCount > 0 && <span className="ml-auto size-1.5 rounded-full bg-success" title={`${b.onlineCount} online`} />}
                  </NavLink>
                ))}
            </div>
          </div>
        ))}
        <button type="button" onClick={() => setCreating(true)} className={link({ isActive: false }) + ' w-full'}>
          <Plus /> New workspace
        </button>
      </nav>
      <div className="border-t border-white/8 p-3">
        <Menu>
          <MenuTrigger asChild>
            <button type="button" className="flex w-full items-center gap-2.5 rounded-lg p-1.5 text-left hover:bg-white/6">
              <Avatar name={user.name} color={user.color} size={30} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] font-semibold">{user.name}</span>
                <span className="block truncate text-[11px] text-linen/50">@{user.handle}</span>
              </span>
              <ChevronsUpDown className="size-4 text-linen/40" />
            </button>
          </MenuTrigger>
          <MenuContent align="start" className="w-56">
            <MenuLabel>{user.email}</MenuLabel>
            <MenuSeparator />
            <MenuItem icon={<LogOut />} onSelect={() => void signOut()}>
              Sign out
            </MenuItem>
          </MenuContent>
        </Menu>
      </div>
      <CreateWorkspaceDialog open={creating} onOpenChange={setCreating} />
    </div>
  );
}

export function AppShell({ title, actions, children }: { title: ReactNode; actions?: ReactNode; children: ReactNode }) {
  const [drawer, setDrawer] = useState(false);
  return (
    <div className="flex h-full">
      <aside className="hidden shrink-0 lg:block">
        <Sidebar />
      </aside>
      {drawer && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <button type="button" aria-label="Close menu" className="absolute inset-0 bg-night/50 animate-fade-in" onClick={() => setDrawer(false)} />
          <div className="relative h-full w-64 animate-slide-in shadow-pop">
            <Sidebar onNavigate={() => setDrawer(false)} />
            <button type="button" aria-label="Close menu" onClick={() => setDrawer(false)} className="absolute right-3 top-4 rounded-lg p-1.5 text-linen/70 hover:bg-white/10">
              <X className="size-5" />
            </button>
          </div>
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-16 shrink-0 items-center gap-3 border-b border-line/80 bg-linen/80 px-4 backdrop-blur sm:px-8">
          <button type="button" className="-ml-1 rounded-lg p-2 text-ink-soft hover:bg-ink/5 lg:hidden" aria-label="Open menu" onClick={() => setDrawer(true)}>
            <MenuIcon className="size-5" />
          </button>
          <div className="min-w-0 flex-1">{title}</div>
          <div className="flex items-center gap-2">
            {actions}
            <NotificationBell />
          </div>
        </header>
        <main className="min-h-0 flex-1 overflow-y-auto scroll-thin">{children}</main>
      </div>
    </div>
  );
}
