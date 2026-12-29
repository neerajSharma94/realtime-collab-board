import { useQuery } from '@tanstack/react-query';
import { Command } from 'cmdk';
import { CornerDownLeft, Home, LayoutGrid, LogOut, Search } from 'lucide-react';
import { Dialog as D } from 'radix-ui';
import { type ReactNode, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useNavigate } from 'react-router';
import { Kbd } from '../../components/ui/Kbd';
import { api, qk } from '../../lib/api';
import { useSignOut } from '../../lib/auth';

export interface PaletteCommand {
  id: string;
  label: string;
  group: string;
  icon?: ReactNode;
  shortcut?: string;
  keywords?: string[];
  run: () => void;
}

// A tiny registry so any screen can contribute context-specific commands.
const registry = new Map<string, PaletteCommand[]>();
const listeners = new Set<() => void>();
let snapshot: PaletteCommand[] = [];
const emit = () => {
  snapshot = [...registry.values()].flat();
  for (const l of listeners) l();
};

export function useRegisterCommands(scope: string, commands: PaletteCommand[]): void {
  const ref = useRef(commands);
  ref.current = commands;
  useEffect(() => {
    registry.set(scope, ref.current);
    emit();
    return () => {
      registry.delete(scope);
      emit();
    };
  });
}

let openPalette: (() => void) | null = null;
export const openCommandPalette = () => openPalette?.();

export function CommandPalette() {
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  const signOut = useSignOut();
  const commands = useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => snapshot,
  );
  const boards = useQuery({ queryKey: qk.allBoards, queryFn: api.allBoards, enabled: open });

  useEffect(() => {
    openPalette = () => setOpen(true);
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      openPalette = null;
    };
  }, []);

  const run = (fn: () => void) => {
    setOpen(false);
    // Let the dialog close (and focus return) before running.
    setTimeout(fn, 0);
  };
  const groups = [...new Set(commands.map((c) => c.group))];

  return (
    <D.Root open={open} onOpenChange={setOpen}>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-[70] bg-night/40 backdrop-blur-[2px] animate-fade-in" />
        <D.Content className="fixed left-1/2 top-[14vh] z-[70] w-[calc(100vw-24px)] max-w-xl -translate-x-1/2 overflow-hidden rounded-panel border border-line bg-paper shadow-pop animate-pop-in" aria-describedby={undefined}>
          <D.Title className="sr-only">Command palette</D.Title>
          <Command label="Command palette" loop className="[&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:pt-3 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wider [&_[cmdk-group-heading]]:text-muted">
            <div className="flex items-center gap-2.5 border-b border-line px-4">
              <Search className="size-4 text-muted" />
              <Command.Input autoFocus placeholder="Type a command or search boards…" className="h-12 flex-1 bg-transparent text-[15px] placeholder:text-muted/70 focus:outline-none" />
              <Kbd>esc</Kbd>
            </div>
            <Command.List className="max-h-[52vh] overflow-y-auto p-1.5 scroll-thin">
              <Command.Empty className="px-4 py-8 text-center text-sm text-muted">No results.</Command.Empty>
              {groups.map((g) => (
                <Command.Group key={g} heading={g}>
                  {commands
                    .filter((c) => c.group === g)
                    .map((c) => (
                      <Item key={c.id} icon={c.icon} shortcut={c.shortcut} keywords={c.keywords} onSelect={() => run(c.run)}>
                        {c.label}
                      </Item>
                    ))}
                </Command.Group>
              ))}
              <Command.Group heading="Boards">
                {boards.data?.boards.map((b) => (
                  <Item key={b.id} icon={<LayoutGrid />} keywords={[b.workspaceName]} onSelect={() => run(() => navigate(`/b/${b.id}`))}>
                    {b.name}
                    <span className="ml-2 text-xs text-muted">{b.workspaceName}</span>
                  </Item>
                ))}
              </Command.Group>
              <Command.Group heading="Go to">
                <Item icon={<Home />} onSelect={() => run(() => navigate('/'))}>
                  Home
                </Item>
                <Item icon={<LogOut />} onSelect={() => run(() => void signOut())}>
                  Sign out
                </Item>
              </Command.Group>
            </Command.List>
            <div className="flex items-center gap-3 border-t border-line px-4 py-2 text-[11px] text-muted">
              <span className="inline-flex items-center gap-1">
                <Kbd>↑</Kbd>
                <Kbd>↓</Kbd> navigate
              </span>
              <span className="inline-flex items-center gap-1">
                <Kbd>
                  <CornerDownLeft className="size-3" />
                </Kbd>{' '}
                run
              </span>
            </div>
          </Command>
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}

function Item({ children, icon, shortcut, keywords, onSelect }: { children: ReactNode; icon?: ReactNode; shortcut?: string; keywords?: string[]; onSelect: () => void }) {
  return (
    <Command.Item
      onSelect={onSelect}
      keywords={keywords}
      className="flex cursor-default items-center gap-3 rounded-lg px-3 py-2 text-sm text-ink data-[selected=true]:bg-ink/5 [&_svg]:size-4 [&_svg]:text-muted"
    >
      {icon}
      <span className="flex flex-1 items-center">{children}</span>
      {shortcut && <Kbd>{shortcut}</Kbd>}
    </Command.Item>
  );
}
