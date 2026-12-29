/**
 * The demo's stand-in for the sync server's rooms: one "server" replica of
 * each board, persisted in its own IndexedDB database (separate from the
 * client cache the app keeps in `corkloom:<boardId>`, which sign-out clears).
 *
 * A tab's board session links to the replica only while it is "online", so
 * the Work offline toggle behaves as it does against the real server. REST
 * handlers that change a board (restore, comment counts) write to the replica
 * with SERVER_ORIGIN, like the server does to its room document.
 */
import { IndexeddbPersistence } from 'y-indexeddb';
import * as Y from 'yjs';
import { PREFIX, loadSeed } from './db';

export const SEED_ORIGIN = 'corkloom-demo:seed';
export const replicaDbName = (boardId: string) => `${PREFIX}board:${boardId}`;

export interface Replica {
  readonly boardId: string;
  readonly doc: Y.Doc;
  /** Resolves to false if the board doesn't exist. */
  readonly ready: Promise<boolean>;
}

interface Entry extends Replica {
  refs: number;
  idb: IndexeddbPersistence;
  closeTimer: ReturnType<typeof setTimeout> | null;
}

const replicas = new Map<string, Entry>();
const changeListeners = new Set<(boardId: string, doc: Y.Doc) => void>();

/** Called after any non-seed change to a replica (used for autosave snapshots). */
export function onReplicaChange(listener: (boardId: string, doc: Y.Doc) => void): void {
  changeListeners.add(listener);
}

export function acquireReplica(boardId: string): Replica {
  let entry = replicas.get(boardId);
  if (!entry) {
    const doc = new Y.Doc();
    const idb = new IndexeddbPersistence(replicaDbName(boardId), doc);
    const ready = idb.whenSynced.then(() => {
      const seed = loadSeed(boardId);
      if (!seed) return false;
      // Idempotent: Yjs ignores structs it already has, so this only fills a fresh database.
      Y.applyUpdate(doc, seed, SEED_ORIGIN);
      return true;
    });
    doc.on('update', (_u: Uint8Array, origin: unknown) => {
      if (origin !== SEED_ORIGIN) for (const l of changeListeners) l(boardId, doc);
    });
    entry = { boardId, doc, idb, ready, refs: 0, closeTimer: null };
    replicas.set(boardId, entry);
  }
  if (entry.closeTimer) {
    clearTimeout(entry.closeTimer);
    entry.closeTimer = null;
  }
  entry.refs++;
  return entry;
}

export function releaseReplica(boardId: string): void {
  const entry = replicas.get(boardId);
  if (!entry) return;
  entry.refs--;
  if (entry.refs > 0) return;
  // Linger briefly, like the server keeps an idle room for a while, so a
  // quick re-open (or React StrictMode's double mount) doesn't reload it.
  entry.closeTimer = setTimeout(() => {
    replicas.delete(boardId);
    void entry.idb.destroy();
    entry.doc.destroy();
  }, 5_000);
}

/** Run `fn` against a board's replica, loading it if no session holds it. */
export async function withReplica<T>(boardId: string, fn: (doc: Y.Doc) => T): Promise<T | null> {
  const replica = acquireReplica(boardId);
  try {
    if (!(await replica.ready)) return null;
    return fn(replica.doc);
  } finally {
    releaseReplica(boardId);
  }
}

/** Close a deleted board's replica in this tab and drop its database. */
export function dropReplica(boardId: string): void {
  const entry = replicas.get(boardId);
  if (entry) {
    replicas.delete(boardId);
    if (entry.closeTimer) clearTimeout(entry.closeTimer);
    void entry.idb.destroy();
    entry.doc.destroy();
  }
  indexedDB.deleteDatabase(replicaDbName(boardId));
}
