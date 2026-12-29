import { colorForUser } from '@corkloom/shared';
import { Bot, Check, ChevronDown, Info, MoreHorizontal, RotateCcw, UserRound, X } from 'lucide-react';
import { type ReactNode, useEffect, useMemo, useState } from 'react';
import { Avatar } from '../components/ui/Avatar';
import { Button } from '../components/ui/Button';
import { Dialog } from '../components/ui/Dialog';
import { Menu, MenuContent, MenuItem, MenuLabel, MenuSeparator, MenuTrigger } from '../components/ui/Menu';
import { Tooltip } from '../components/ui/Tooltip';
import { cn } from '../components/ui/cn';
import { useRegisterCommands } from '../features/command/CommandPalette';
import { botPeople } from './bots';
import { readDb } from './db';
import { bannerDismissed, botsEnabled, currentUserId, onEvent, setBannerDismissed, setBotsEnabled, signIn } from './events';
import { resetDemo } from './lifecycle';

export const REPO_URL = 'https://github.com/neerajSharma94/realtime-collab-board';
const SEEDED = ['ava', 'leo', 'mia', 'sam'];

function GitHubMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" aria-hidden className={className} fill="currentColor">
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z" />
    </svg>
  );
}

/** Seeded people with their role in the demo workspace. */
function usePeople() {
  return useMemo(() => {
    const db = readDb();
    const workspace = db.workspaces[0];
    return db.users
      .filter((u) => SEEDED.includes(u.handle))
      .map((u) => ({
        id: u.id,
        name: u.name,
        color: colorForUser(u.id),
        role: db.members.find((m) => m.userId === u.id && m.workspaceId === workspace?.id)?.role ?? 'viewer',
      }));
  }, []);
}

function switchUser(id: string) {
  signIn(id);
  // The cached "me" query belongs to the previous person.
  localStorage.removeItem('corkloom:query-cache');
  location.reload();
}

const roleLabel = (role: string) => role[0]!.toUpperCase() + role.slice(1);

/**
 * Demo-only chrome around the app: a slim, dismissible banner with the
 * simulated-teammate toggle, a person switcher and "Reset demo data". The
 * same actions are always available from the ⌘K command palette.
 */
export function DemoChrome({ children }: { children: ReactNode }) {
  const [dismissed, setDismissed] = useState(bannerDismissed);
  const [bots, setBots] = useState(botsEnabled);
  const [confirmReset, setConfirmReset] = useState(false);
  const [userId, setUserId] = useState(currentUserId);
  const people = usePeople();
  const me = people.find((p) => p.id === userId);
  const botUsers = useMemo(() => botPeople(userId), [userId]);
  const botNames = botUsers.map((p) => p.name.split(' ')[0]).join(' & ');

  useEffect(
    () =>
      onEvent((e) => {
        if (e.type === 'bots') setBots(e.on);
        if (e.type === 'banner') setDismissed(bannerDismissed());
        if (e.type === 'session') setUserId(currentUserId());
      }),
    [],
  );

  useRegisterCommands('demo', [
    {
      id: 'demo-bots',
      group: 'Demo',
      label: bots ? `Pause simulated teammates (${botNames})` : `Resume simulated teammates (${botNames})`,
      icon: <Bot />,
      keywords: ['bots', 'demo'],
      run: () => setBotsEnabled(!bots),
    },
    ...people
      .filter((p) => p.id !== me?.id)
      .map((p) => ({ id: `demo-as-${p.id}`, group: 'Demo', label: `View the demo as ${p.name} (${roleLabel(p.role)})`, icon: <UserRound />, keywords: ['switch', 'user', 'role'], run: () => switchUser(p.id) })),
    { id: 'demo-reset', group: 'Demo', label: 'Reset demo data', icon: <RotateCcw />, keywords: ['demo', 'clear'], run: () => setConfirmReset(true) },
    ...(dismissed ? [{ id: 'demo-banner', group: 'Demo', label: 'Show the demo banner', icon: <Info />, run: () => setBannerDismissed(false) }] : []),
  ]);

  const botsToggle = (
    <Tooltip label="Scripted teammates who edit through the same CRDT sync as a second tab. Your undo never touches their changes.">
      <button
        type="button"
        role="switch"
        aria-checked={bots}
        onClick={() => setBotsEnabled(!bots)}
        className="inline-flex h-7 items-center gap-2 rounded-full border border-white/12 bg-white/6 pl-1.5 pr-2 font-medium text-linen/85 transition hover:bg-white/10"
      >
        <span className="flex -space-x-1.5">
          {botUsers.map((p) => (
            <Avatar key={p.id} name={p.name} color={p.color} size={18} className={cn('ring-2 ring-night transition', !bots && 'grayscale opacity-50')} />
          ))}
        </span>
        <span className="whitespace-nowrap">{botNames}</span>
        <span className={cn('relative h-3.5 w-6 rounded-full transition', bots ? 'bg-success' : 'bg-white/20')}>
          <span className={cn('absolute top-0.5 size-2.5 rounded-full bg-white transition-all', bots ? 'left-3' : 'left-0.5')} />
        </span>
      </button>
    </Tooltip>
  );

  const personMenu = (
    <Menu>
      <MenuTrigger asChild>
        <button type="button" className="inline-flex h-7 items-center gap-1.5 rounded-full px-2 font-medium text-linen/85 transition hover:bg-white/10" aria-label="Switch demo person">
          {me && <Avatar name={me.name} color={me.color} size={18} />}
          <span className="whitespace-nowrap">
            {me ? me.name.split(' ')[0] : 'Signed out'}
            {me && <span className="text-linen/50"> · {roleLabel(me.role)}</span>}
          </span>
          <ChevronDown className="size-3.5 text-linen/50" />
        </button>
      </MenuTrigger>
      <MenuContent className="w-64">
        <MenuLabel>View the demo as</MenuLabel>
        {people.map((p) => (
          <MenuItem key={p.id} icon={<Avatar name={p.name} color={p.color} size={18} />} onSelect={() => p.id !== me?.id && switchUser(p.id)}>
            <span className="flex items-center gap-2">
              <span className="flex-1">{p.name}</span>
              <span className="text-xs text-muted">{roleLabel(p.role)}</span>
              {p.id === me?.id && <Check className="size-3.5 text-success" />}
            </span>
          </MenuItem>
        ))}
        <p className="px-2.5 pb-1.5 pt-1 text-[11.5px] leading-snug text-muted">Each tab can be a different person. Sam is a viewer, so his boards are read-only.</p>
      </MenuContent>
    </Menu>
  );

  return (
    <div className="flex h-full flex-col">
      {!dismissed && (
        <div role="region" aria-label="Demo notice" data-testid="demo-banner" className="relative z-[45] flex min-h-10 shrink-0 items-center gap-x-3 bg-night py-1.5 pl-3 pr-1.5 text-[12.5px] text-linen/80 sm:pl-4">
          <span className="relative flex size-2 shrink-0" aria-hidden>
            <span className="absolute inset-0 animate-ping rounded-full bg-thread/70 [animation-duration:2.4s]" />
            <span className="relative size-2 rounded-full bg-thread" />
          </span>
          <p className="min-w-0 leading-snug">
            <strong className="font-semibold text-linen">Live demo:</strong> runs entirely in your browser with sample data
            <span className="hidden text-linen/50 2xl:inline"> · open it in two tabs to see real-time sync</span>
          </p>
          <a
            href={REPO_URL}
            target="_blank"
            rel="noreferrer"
            className="inline-flex shrink-0 items-center gap-1.5 font-semibold text-thread hover:text-[#ff8a57] hover:underline max-sm:-mx-1 max-sm:p-1"
          >
            <GitHubMark className="size-3.5 max-sm:size-4" />
            <span className="max-lg:hidden">Run the full stack</span>
            <span className="max-sm:sr-only lg:hidden">Code</span>
          </a>
          <div className="ml-auto flex shrink-0 items-center gap-1">
            <div className="hidden items-center gap-1 lg:flex">
              {me && botsToggle}
              {personMenu}
              <button type="button" onClick={() => setConfirmReset(true)} className="inline-flex h-7 items-center gap-1.5 rounded-full px-2 font-medium text-linen/70 transition hover:bg-white/10 hover:text-linen">
                <RotateCcw className="size-3.5" /> Reset demo data
              </button>
            </div>
            <Menu>
              <MenuTrigger asChild>
                <button type="button" aria-label="Demo options" className="grid size-7 place-items-center rounded-full text-linen/70 hover:bg-white/10 hover:text-linen lg:hidden">
                  <MoreHorizontal className="size-4" />
                </button>
              </MenuTrigger>
              <MenuContent className="w-64">
                <MenuItem icon={<Bot />} onSelect={() => setBotsEnabled(!bots)}>
                  {bots ? 'Pause' : 'Resume'} simulated teammates
                </MenuItem>
                <MenuSeparator />
                <MenuLabel>View the demo as</MenuLabel>
                {people.map((p) => (
                  <MenuItem key={p.id} icon={<Avatar name={p.name} color={p.color} size={18} />} onSelect={() => p.id !== me?.id && switchUser(p.id)}>
                    <span className="flex items-center gap-2">
                      <span className="flex-1">{p.name}</span>
                      <span className="text-xs text-muted">{roleLabel(p.role)}</span>
                      {p.id === me?.id && <Check className="size-3.5 text-success" />}
                    </span>
                  </MenuItem>
                ))}
                <MenuSeparator />
                <MenuItem icon={<RotateCcw />} onSelect={() => setConfirmReset(true)}>
                  Reset demo data
                </MenuItem>
                <MenuItem icon={<GitHubMark />} onSelect={() => window.open(REPO_URL, '_blank', 'noopener')}>
                  Source and full-stack setup
                </MenuItem>
              </MenuContent>
            </Menu>
            <button type="button" aria-label="Dismiss demo banner" onClick={() => setBannerDismissed(true)} className="grid size-7 place-items-center rounded-full text-linen/55 hover:bg-white/10 hover:text-linen">
              <X className="size-4" />
            </button>
          </div>
        </div>
      )}
      <div className="relative min-h-0 flex-1">{children}</div>
      <Dialog
        open={confirmReset}
        onOpenChange={setConfirmReset}
        title="Reset demo data?"
        description="This deletes the changes made in this browser (boards, cards, comments, versions) and restores the sample Lumen Atlas workspace. Open tabs reload."
      >
        <div className="flex justify-end gap-2 px-6 pb-5 pt-5">
          <Button variant="ghost" onClick={() => setConfirmReset(false)}>
            Cancel
          </Button>
          <Button variant="danger" onClick={resetDemo}>
            <RotateCcw className="size-4" /> Reset
          </Button>
        </div>
      </Dialog>
    </div>
  );
}
