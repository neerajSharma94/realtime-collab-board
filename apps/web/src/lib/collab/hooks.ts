import { createContext, use, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { Awareness } from 'y-protocols/awareness';
import type * as Y from 'yjs';
import { BoardSession, type PresenceState, type PresenceUser, type SessionSnapshot } from './session';

export function useBoardSession(boardId: string, user: PresenceUser | null): BoardSession | null {
  const [session, setSession] = useState<BoardSession | null>(null);
  const userId = user?.id;
  const userRef = useRef(user);
  userRef.current = user;
  useEffect(() => {
    if (!userId || !userRef.current) return;
    const s = new BoardSession(boardId, userRef.current);
    setSession(s);
    // Handy for debugging and used by e2e tests to simulate network loss.
    (window as unknown as { __corkloom?: BoardSession }).__corkloom = s;
    return () => {
      s.destroy();
      setSession(null);
    };
  }, [boardId, userId]);
  return session;
}

const noopSubscribe = () => () => undefined;
const EMPTY: SessionSnapshot = { status: 'connecting', ready: false, synced: false, offlineEdits: false, closeCode: null };

export function useSessionSnapshot(session: BoardSession | null): SessionSnapshot {
  return useSyncExternalStore(session?.subscribe ?? noopSubscribe, session?.getSnapshot ?? (() => EMPTY));
}

/** Re-render whenever the document changes; returns a version counter. */
export function useDocVersion(doc: Y.Doc | null | undefined): number {
  const versionRef = useRef(0);
  const subscribe = useMemo(
    () => (cb: () => void) => {
      if (!doc) return () => undefined;
      const onUpdate = () => {
        versionRef.current++;
        cb();
      };
      doc.on('update', onUpdate);
      return () => doc.off('update', onUpdate);
    },
    [doc],
  );
  return useSyncExternalStore(subscribe, () => versionRef.current);
}

/** Derive data from the document, recomputed only when it changes. */
export function useDocSelector<T>(doc: Y.Doc | null | undefined, selector: (doc: Y.Doc) => T, fallback: T): T {
  const version = useDocVersion(doc);
  const selectorRef = useRef(selector);
  selectorRef.current = selector;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => (doc ? selectorRef.current(doc) : fallback), [doc, version]);
}

export interface RemotePeer {
  clientId: number;
  state: PresenceState;
}

/** Other participants' presence (excluding this tab), re-rendering on change. */
export function useRemotePeers(awareness: Awareness | null | undefined): RemotePeer[] {
  const cache = useRef<RemotePeer[]>([]);
  const subscribe = useMemo(
    () => (cb: () => void) => {
      if (!awareness) return () => undefined;
      const onChange = () => {
        const peers: RemotePeer[] = [];
        awareness.getStates().forEach((state, clientId) => {
          if (clientId !== awareness.clientID && (state as PresenceState).user) peers.push({ clientId, state: state as PresenceState });
        });
        cache.current = peers;
        cb();
      };
      onChange();
      awareness.on('change', onChange);
      return () => awareness.off('change', onChange);
    },
    [awareness],
  );
  return useSyncExternalStore(subscribe, () => cache.current);
}

/** Unique remote users (a user may have several tabs open). */
export function uniqueUsers(peers: RemotePeer[]): (PresenceState & { clientId: number })[] {
  const seen = new Map<string, PresenceState & { clientId: number }>();
  for (const p of peers) if (!seen.has(p.state.user.id)) seen.set(p.state.user.id, { ...p.state, clientId: p.clientId });
  return [...seen.values()];
}

export interface BoardContextValue {
  session: BoardSession;
  boardId: string;
  canEdit: boolean;
  me: PresenceUser;
  following: number | null;
  setFollowing: (clientId: number | null) => void;
}

export const BoardContext = createContext<BoardContextValue | null>(null);

export function useBoard(): BoardContextValue {
  const ctx = use(BoardContext);
  if (!ctx) throw new Error('useBoard outside BoardContext');
  return ctx;
}
