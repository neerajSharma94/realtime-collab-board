import { LOCAL_ORIGIN, undoScope } from '@corkloom/shared';
import { IndexeddbPersistence } from 'y-indexeddb';
import type { Awareness } from 'y-protocols/awareness';
import { WebsocketProvider } from 'y-websocket';
import * as Y from 'yjs';

export type ConnectionStatus = 'connecting' | 'connected' | 'offline';

export interface PresenceUser {
  id: string;
  name: string;
  color: string;
}

export interface PresenceState {
  user: PresenceUser;
  view?: 'kanban' | 'whiteboard';
  /** Cursor in whiteboard world coordinates. */
  cursor?: { x: number; y: number } | null;
  /** Visible world rectangle + zoom, used for follow mode and the minimap. */
  camera?: { x: number; y: number; zoom: number; w: number; h: number };
  /** Selected whiteboard shape ids. */
  selection?: string[];
  /** Kanban card the user has open. */
  cardId?: string | null;
  /** Kanban card the user is dragging. */
  draggingCardId?: string | null;
}

export interface SessionSnapshot {
  status: ConnectionStatus;
  /** First sync with the server finished (or local IndexedDB data loaded). */
  ready: boolean;
  synced: boolean;
  /** Local edits were made while disconnected and haven't been confirmed yet. */
  offlineEdits: boolean;
  closeCode: number | null;
}

const wsBase = () => `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws/boards`;

/** The part of the y-websocket provider API a session relies on. */
export interface SyncProvider {
  readonly awareness: Awareness;
  on(event: 'status', handler: (event: { status: string }) => void): void;
  on(event: 'sync', handler: (synced: boolean) => void): void;
  on(event: 'connection-close', handler: (event: CloseEvent | null) => void): void;
  connect(): void;
  disconnect(): void;
  destroy(): void;
}

type SyncProviderFactory = (boardId: string, doc: Y.Doc) => SyncProvider;

let createProvider: SyncProviderFactory = (boardId, doc) => new WebsocketProvider(wsBase(), boardId, doc, { maxBackoffTime: 5000 });

/** Swap the transport (the static demo build syncs tabs over BroadcastChannel instead of a server). */
export function setSyncProviderFactory(factory: SyncProviderFactory): void {
  createProvider = factory;
}

/**
 * Owns the CRDT document for one board and its three replicas:
 * memory (Y.Doc) <-> IndexedDB (offline persistence) <-> server (WebSocket).
 *
 * Edits are applied locally first and stored in IndexedDB, so the board works
 * fully offline; when the socket reconnects, the y-protocols handshake
 * exchanges state vectors and both sides send exactly what the other lacks.
 */
export class BoardSession {
  readonly doc = new Y.Doc();
  readonly provider: SyncProvider;
  readonly idb: IndexeddbPersistence;
  readonly undo: Y.UndoManager;
  private snapshot: SessionSnapshot = { status: 'connecting', ready: false, synced: false, offlineEdits: false, closeCode: null };
  private readonly listeners = new Set<() => void>();
  private destroyed = false;
  private manualOffline = false;

  constructor(
    readonly boardId: string,
    user: PresenceUser,
  ) {
    this.idb = new IndexeddbPersistence(`corkloom:${boardId}`, this.doc);
    this.provider = createProvider(boardId, this.doc);
    this.undo = new Y.UndoManager(undoScope(this.doc), { trackedOrigins: new Set([LOCAL_ORIGIN]), captureTimeout: 400 });
    this.provider.awareness.setLocalState({ user } satisfies PresenceState);

    void this.idb.whenSynced.then(() => {
      // Local data is enough to render immediately (offline-first).
      if (this.idb.db && this.doc.share.size > 0) this.set({ ready: true });
    });
    this.provider.on('status', ({ status }: { status: string }) => {
      this.set({ status: status === 'connected' ? 'connected' : navigator.onLine && !this.manualOffline ? 'connecting' : 'offline' });
    });
    this.provider.on('sync', (synced: boolean) => {
      this.set({ synced, ready: this.snapshot.ready || synced, offlineEdits: synced ? false : this.snapshot.offlineEdits });
    });
    this.provider.on('connection-close', (event: CloseEvent | null) => {
      if (event && event.code >= 4000) this.set({ closeCode: event.code });
      this.set({ synced: false });
    });
    this.doc.on('update', (_u: Uint8Array, origin: unknown) => {
      if (origin === LOCAL_ORIGIN && this.snapshot.status !== 'connected') this.set({ offlineEdits: true });
    });
    window.addEventListener('online', this.onNetwork);
    window.addEventListener('offline', this.onNetwork);
  }

  private readonly onNetwork = () => {
    if (!navigator.onLine) this.set({ status: 'offline' });
    else if (this.snapshot.status === 'offline' && !this.manualOffline) this.set({ status: 'connecting' });
  };

  private set(patch: Partial<SessionSnapshot>) {
    const next = { ...this.snapshot, ...patch };
    if ((Object.keys(patch) as (keyof SessionSnapshot)[]).every((k) => next[k] === this.snapshot[k])) return;
    this.snapshot = next;
    for (const l of this.listeners) l();
  }

  getSnapshot = (): SessionSnapshot => this.snapshot;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  get awareness() {
    return this.provider.awareness;
  }

  setPresence(patch: Partial<PresenceState>): void {
    const cur = (this.awareness.getLocalState() ?? {}) as PresenceState;
    this.awareness.setLocalState({ ...cur, ...patch });
  }

  /** Simulate going offline/online (used by the connection menu and e2e tests). */
  setNetworkEnabled(enabled: boolean): void {
    this.manualOffline = !enabled;
    if (enabled) {
      this.set({ status: 'connecting' });
      this.provider.connect();
    } else {
      this.provider.disconnect();
      this.set({ status: 'offline', synced: false });
    }
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    window.removeEventListener('online', this.onNetwork);
    window.removeEventListener('offline', this.onNetwork);
    this.undo.destroy();
    this.provider.destroy();
    void this.idb.destroy();
    this.doc.destroy();
    this.listeners.clear();
  }
}

/** Remove every locally cached board (on sign-out). */
export async function clearLocalBoards(): Promise<void> {
  if (!('databases' in indexedDB)) return;
  const dbs = await indexedDB.databases();
  await Promise.all(
    dbs
      .filter((d) => d.name?.startsWith('corkloom:'))
      .map(
        (d) =>
          new Promise<void>((resolve) => {
            const req = indexedDB.deleteDatabase(d.name!);
            req.onsuccess = req.onerror = req.onblocked = () => resolve();
          }),
      ),
  );
}
