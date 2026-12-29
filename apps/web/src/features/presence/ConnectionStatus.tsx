import { CloudOff, Loader2, Wifi, WifiOff } from 'lucide-react';
import { Menu, MenuContent, MenuItem, MenuLabel, MenuSeparator, MenuTrigger } from '../../components/ui/Menu';
import { cn } from '../../components/ui/cn';
import { useBoard, useSessionSnapshot } from '../../lib/collab/hooks';

/** Live / connecting / offline indicator, with a manual "work offline" toggle. */
export function ConnectionStatus() {
  const { session } = useBoard();
  const snap = useSessionSnapshot(session);
  const live = snap.status === 'connected' && snap.synced;
  const offline = snap.status === 'offline';
  const label = live ? 'Live' : offline ? (snap.offlineEdits ? 'Offline · edits saved locally' : 'Offline') : snap.offlineEdits ? 'Syncing your edits…' : 'Connecting…';
  return (
    <Menu>
      <MenuTrigger asChild>
        <button
          type="button"
          data-testid="connection-status"
          data-status={live ? 'live' : offline ? 'offline' : 'connecting'}
          className={cn(
            'inline-flex h-8 items-center gap-1.5 rounded-full border px-2.5 text-xs font-semibold transition',
            live ? 'border-success/25 bg-success/8 text-success' : offline ? 'border-line-strong bg-linen-deep text-ink-soft' : 'border-warn/30 bg-warn/10 text-[#8a6400]',
          )}
        >
          {live ? <span className="size-2 rounded-full bg-success shadow-[0_0_0_3px_rgb(47_158_68/0.18)]" /> : offline ? <WifiOff className="size-3.5" /> : <Loader2 className="size-3.5 animate-spin" />}
          <span className="max-md:sr-only">{label}</span>
        </button>
      </MenuTrigger>
      <MenuContent className="w-72">
        <MenuLabel>Sync</MenuLabel>
        <p className="px-2.5 pb-2 text-[12.5px] leading-snug text-muted">
          {live
            ? 'Connected. Every change is merged conflict-free and saved on the server and on this device.'
            : offline
              ? 'You can keep working. Changes are stored in this browser and merge automatically when you reconnect.'
              : 'Reconnecting… your edits are safe on this device.'}
        </p>
        <MenuSeparator />
        {offline ? (
          <MenuItem icon={<Wifi />} onSelect={() => session.setNetworkEnabled(true)}>
            Go back online
          </MenuItem>
        ) : (
          <MenuItem icon={<CloudOff />} onSelect={() => session.setNetworkEnabled(false)}>
            Work offline
          </MenuItem>
        )}
      </MenuContent>
    </Menu>
  );
}
