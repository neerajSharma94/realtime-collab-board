/**
 * Static demo build (VITE_DEMO=1): boots an in-browser stand-in for the
 * Corkloom backend before the app renders.
 *
 *   REST  /api/*      fetch adapter (api.ts) over localStorage (db.ts)
 *   SSE   /api/stream EventSource replacement fed by a BroadcastChannel (events.ts)
 *   Sync  /ws/boards  y-protocols over BroadcastChannel + IndexedDB replicas (provider.ts)
 *
 * Nothing here is bundled into the normal build: main.tsx imports it
 * dynamically behind `import.meta.env.VITE_DEMO`.
 */
import type { ComponentType, ReactNode } from 'react';
import { setSyncProviderFactory } from '../lib/collab/session';
import { installFetch } from './api';
import { DemoChrome } from './DemoChrome';
import { readDb } from './db';
import { DEFAULT_USER_ID, DemoEventSource, currentUserId, ensureSignedIn, onEvent, signIn } from './events';
import { prepareData } from './lifecycle';
import { DemoProvider } from './provider';

export async function bootDemo(): Promise<ComponentType<{ children: ReactNode }>> {
  await prepareData();
  ensureSignedIn();
  // A reset drops accounts created in the demo; fall back to the default person.
  const me = currentUserId();
  if (me && !readDb().users.some((u) => u.id === me)) signIn(DEFAULT_USER_ID);

  installFetch();
  window.EventSource = DemoEventSource as unknown as typeof EventSource;
  setSyncProviderFactory((boardId, doc) => new DemoProvider(boardId, doc));
  onEvent((e) => {
    // Another tab reset the demo: reload once it has re-seeded.
    if (e.type === 'reset') setTimeout(() => location.reload(), 1200);
  });
  return DemoChrome;
}
