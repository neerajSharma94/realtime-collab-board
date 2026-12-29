import { Crosshair, Eye, LayoutGrid, PenTool } from 'lucide-react';
import { Avatar } from '../../components/ui/Avatar';
import { Menu, MenuContent, MenuItem, MenuLabel, MenuTrigger } from '../../components/ui/Menu';
import { Tooltip } from '../../components/ui/Tooltip';
import { uniqueUsers, useBoard, useRemotePeers } from '../../lib/collab/hooks';

/** Avatars of everyone on the board; pick one to follow their viewport. */
export function PresenceBar() {
  const { session, me, following, setFollowing } = useBoard();
  const peers = useRemotePeers(session.awareness);
  const users = uniqueUsers(peers);
  const shown = users.slice(0, 4);
  return (
    <div className="flex items-center gap-2" data-testid="presence">
      <div className="flex -space-x-2">
        {shown.map((u) => (
          <Tooltip key={u.user.id} label={`${u.user.name} · ${u.view === 'whiteboard' ? 'on the whiteboard' : 'on the kanban'}${following === u.clientId ? ' (following)' : ''}`}>
            <button
              type="button"
              onClick={() => setFollowing(following === u.clientId ? null : u.clientId)}
              aria-label={`${following === u.clientId ? 'Stop following' : 'Follow'} ${u.user.name}`}
              aria-pressed={following === u.clientId}
              className="relative rounded-full transition hover:z-10 hover:-translate-y-0.5"
            >
              <Avatar name={u.user.name} color={u.user.color} size={30} className="ring-[2.5px] ring-paper" />
              {following === u.clientId && <span className="absolute -inset-[3px] rounded-full border-2" style={{ borderColor: u.user.color }} />}
              <span className="absolute -bottom-0.5 -right-0.5 grid size-3.5 place-items-center rounded-full bg-paper text-muted ring-1 ring-line">
                {u.view === 'whiteboard' ? <PenTool className="size-2" /> : <LayoutGrid className="size-2" />}
              </span>
            </button>
          </Tooltip>
        ))}
      </div>
      {users.length > shown.length && (
        <Menu>
          <MenuTrigger asChild>
            <button type="button" className="grid size-[30px] place-items-center rounded-full bg-linen-deep text-[11px] font-semibold text-ink-soft ring-[2.5px] ring-paper">
              +{users.length - shown.length}
            </button>
          </MenuTrigger>
          <MenuContent>
            <MenuLabel>Online now</MenuLabel>
            {users.map((u) => (
              <MenuItem key={u.user.id} icon={<Crosshair />} onSelect={() => setFollowing(u.clientId)}>
                Follow {u.user.name}
              </MenuItem>
            ))}
          </MenuContent>
        </Menu>
      )}
      {users.length === 0 && (
        <span className="hidden items-center gap-1.5 text-xs text-muted xl:inline-flex">
          <Eye className="size-3.5" /> Only you
        </span>
      )}
      <span className="sr-only">You are {me.name}</span>
    </div>
  );
}
