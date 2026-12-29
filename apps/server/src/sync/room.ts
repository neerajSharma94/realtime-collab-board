import { type Role, SERVER_ORIGIN, type User, canEdit } from '@corkloom/shared';
import type { FastifyBaseLogger } from 'fastify';
import * as decoding from 'lib0/decoding';
import * as encoding from 'lib0/encoding';
import { WebSocket } from 'ws';
import * as awarenessProtocol from 'y-protocols/awareness';
import * as syncProtocol from 'y-protocols/sync';
import * as Y from 'yjs';
import type { ActivityRecorder } from '../services/activity.js';
import type { PresenceTracker } from '../services/presence.js';
import { trackActivity } from './activity-tracker.js';
import { type RedisBus, roomChannel } from './bus.js';
import type { Persistence } from './persistence.js';
import {
  MSG_AWARENESS,
  MSG_QUERY_AWARENESS,
  MSG_SYNC,
  decodeAwarenessUpdate,
  encodeAwareness,
  encodeQueryAwareness,
  encodeSyncStep1,
  encodeUpdate,
} from './protocol.js';

/** Transaction origin for updates received from another instance via Redis. */
export const REDIS_ORIGIN = 'corkloom:redis';
/** Transaction origin for updates replayed from Postgres. */
export const PERSISTENCE_ORIGIN = 'corkloom:persistence';

let connSeq = 0;

/** One authenticated WebSocket client in a room. Used as the Yjs transaction origin for its updates. */
export class Connection {
  readonly id = `c${++connSeq}`;
  readonly awarenessIds = new Set<number>();
  isAlive = true;

  constructor(
    readonly ws: WebSocket,
    readonly user: User,
    readonly role: Role,
  ) {}

  get canWrite(): boolean {
    return canEdit(this.role);
  }

  send(message: Uint8Array): void {
    if (this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(message, (err) => {
      if (err) this.ws.terminate();
    });
  }
}

export interface RoomDeps {
  instanceId: string;
  bus: RedisBus;
  persistence: Persistence;
  activity: ActivityRecorder;
  presence: PresenceTracker;
  log: FastifyBaseLogger;
  /** Called (at most every AUTO_VERSION_MINUTES) when the room has unsnapshotted edits. */
  onAutoVersion: (room: Room) => Promise<void>;
  autoVersionMs: number;
}

/**
 * A live board document on this instance.
 *
 * Data flow for an edit made by a client connected here:
 *   client -> applyUpdate(origin = Connection)
 *          -> broadcast to other local clients
 *          -> publish to Redis (other instances apply with REDIS_ORIGIN and
 *             forward to *their* local clients, but do not re-publish)
 *          -> enqueue for Postgres (only the receiving instance persists)
 *
 * Redis is treated as just another y-protocols peer: when an instance loads a
 * room it publishes SyncStep1, and instances that already hold the room reply
 * with SyncStep2, so updates not yet flushed to Postgres are never missed.
 */
export class Room {
  readonly doc = new Y.Doc();
  readonly awareness = new awarenessProtocol.Awareness(this.doc);
  readonly conns = new Set<Connection>();
  /** Non-socket users of the room (REST handlers restoring versions etc.). */
  holders = 0;
  /** True when local edits happened since the last version snapshot. */
  dirtySinceVersion = false;
  private unsubscribe: (() => Promise<void>) | null = null;
  private stopTracking: (() => void) | null = null;
  private versionTimer: NodeJS.Timeout | null = null;
  destroyed = false;

  constructor(
    readonly boardId: string,
    readonly workspaceId: string,
    private readonly deps: RoomDeps,
  ) {
    // The server is not a participant: it never publishes its own awareness state.
    this.awareness.setLocalState(null);
    this.doc.on('update', this.onDocUpdate);
    this.awareness.on('update', this.onAwarenessUpdate);
  }

  async load(): Promise<void> {
    const { bus, persistence } = this.deps;
    // Subscribe first so nothing published while we read Postgres is missed.
    this.unsubscribe = await bus.subscribe(roomChannel(this.boardId), this.onBusMessage);
    await persistence.flush(this.boardId);
    const updates = await persistence.load(this.boardId);
    Y.transact(this.doc, () => {
      for (const u of updates) Y.applyUpdate(this.doc, u, PERSISTENCE_ORIGIN);
    }, PERSISTENCE_ORIGIN);
    // Ask peer instances for anything they hold that Postgres doesn't yet.
    void bus.publish(roomChannel(this.boardId), encodeSyncStep1(this.doc));
    void bus.publish(roomChannel(this.boardId), encodeQueryAwareness());
    this.stopTracking = trackActivity(this.doc, this.boardId, this.deps.activity, (origin) =>
      origin instanceof Connection ? origin.user.id : null,
    );
    this.versionTimer = setInterval(() => {
      if (this.dirtySinceVersion) void this.deps.onAutoVersion(this);
    }, this.deps.autoVersionMs);
    this.versionTimer.unref();
  }

  get isIdle(): boolean {
    return this.conns.size === 0 && this.holders === 0;
  }

  // ---------------------------------------------------------------- outgoing

  private broadcast(message: Uint8Array, except?: Connection): void {
    for (const c of this.conns) if (c !== except) c.send(message);
  }

  private readonly onDocUpdate = (update: Uint8Array, origin: unknown) => {
    const message = encodeUpdate(update);
    this.broadcast(message, origin instanceof Connection ? origin : undefined);
    if (origin === PERSISTENCE_ORIGIN) return;
    if (origin !== REDIS_ORIGIN) {
      void this.deps.bus.publish(roomChannel(this.boardId), message);
    }
    if (origin instanceof Connection || origin === SERVER_ORIGIN) {
      this.deps.persistence.enqueue(this.boardId, update);
      this.dirtySinceVersion = true;
    }
  };

  private readonly onAwarenessUpdate = (
    { added, updated, removed }: { added: number[]; updated: number[]; removed: number[] },
    origin: unknown,
  ) => {
    const changed = [...added, ...updated, ...removed];
    if (origin instanceof Connection) {
      for (const id of added) origin.awarenessIds.add(id);
      for (const id of removed) origin.awarenessIds.delete(id);
    }
    const message = encodeAwareness(this.awareness, changed);
    this.broadcast(message);
    if (origin !== REDIS_ORIGIN) void this.deps.bus.publish(roomChannel(this.boardId), message);
  };

  // ---------------------------------------------------------------- clients

  addConnection(conn: Connection): void {
    this.conns.add(conn);
    this.deps.presence.join(this.boardId, conn.id, conn.user.id);
    // Start the sync handshake: server state vector; the client answers with
    // what we're missing (including edits it made while offline).
    conn.send(encodeSyncStep1(this.doc));
    const states = [...this.awareness.getStates().keys()];
    if (states.length > 0) conn.send(encodeAwareness(this.awareness, states));
  }

  removeConnection(conn: Connection): void {
    if (!this.conns.delete(conn)) return;
    this.deps.presence.leave(this.boardId, conn.id);
    if (conn.awarenessIds.size > 0) {
      awarenessProtocol.removeAwarenessStates(this.awareness, [...conn.awarenessIds], null);
    }
  }

  handleMessage(conn: Connection, data: Uint8Array): void {
    const decoder = decoding.createDecoder(data);
    const type = decoding.readVarUint(decoder);
    switch (type) {
      case MSG_SYNC: {
        const encoder = encoding.createEncoder();
        encoding.writeVarUint(encoder, MSG_SYNC);
        const subtype = decoding.peekVarUint(decoder);
        if (subtype === syncProtocol.messageYjsSyncStep1) {
          decoding.readVarUint(decoder);
          syncProtocol.readSyncStep1(decoder, encoder, this.doc);
        } else if (conn.canWrite) {
          syncProtocol.readSyncMessage(decoder, encoder, this.doc, conn);
        } else {
          // Viewers get read-only sync: their updates are dropped server-side.
          return;
        }
        if (encoding.length(encoder) > 1) conn.send(encoding.toUint8Array(encoder));
        return;
      }
      case MSG_AWARENESS: {
        const update = decoding.readVarUint8Array(decoder);
        // Clients may only publish presence for themselves.
        const entries = decodeAwarenessUpdate(update);
        const forged = entries.some((e) => {
          if (e.state === null) return !conn.awarenessIds.has(e.clientId);
          const user = e.state.user as { id?: unknown } | undefined;
          return user !== undefined && user.id !== conn.user.id;
        });
        if (forged) return;
        awarenessProtocol.applyAwarenessUpdate(this.awareness, update, conn);
        return;
      }
      case MSG_QUERY_AWARENESS: {
        conn.send(encodeAwareness(this.awareness, [...this.awareness.getStates().keys()]));
        return;
      }
      default:
        // Unknown message types are ignored (forward compatibility).
        return;
    }
  }

  // ---------------------------------------------------------------- redis

  private readonly onBusMessage = (payload: Uint8Array) => {
    if (this.destroyed) return;
    try {
      const decoder = decoding.createDecoder(payload);
      const type = decoding.readVarUint(decoder);
      if (type === MSG_SYNC) {
        const encoder = encoding.createEncoder();
        encoding.writeVarUint(encoder, MSG_SYNC);
        const subtype = syncProtocol.readSyncMessage(decoder, encoder, this.doc, REDIS_ORIGIN);
        if (subtype === syncProtocol.messageYjsSyncStep1 && encoding.length(encoder) > 1) {
          void this.deps.bus.publish(roomChannel(this.boardId), encoding.toUint8Array(encoder));
        }
      } else if (type === MSG_AWARENESS) {
        awarenessProtocol.applyAwarenessUpdate(this.awareness, decoding.readVarUint8Array(decoder), REDIS_ORIGIN);
      } else if (type === MSG_QUERY_AWARENESS) {
        const local = [...this.conns].flatMap((c) => [...c.awarenessIds]);
        if (local.length > 0) {
          void this.deps.bus.publish(roomChannel(this.boardId), encodeAwareness(this.awareness, local));
        }
      }
    } catch (err) {
      this.deps.log.warn({ err, boardId: this.boardId }, 'bad message from redis');
    }
  };

  /** Close every client socket (board deleted / permissions changed). */
  closeAll(code: number, reason: string, filter: (c: Connection) => boolean = () => true): void {
    for (const c of [...this.conns]) {
      if (filter(c)) c.ws.close(code, reason);
    }
  }

  async destroy(): Promise<void> {
    if (this.destroyed) return;
    this.destroyed = true;
    if (this.versionTimer) clearInterval(this.versionTimer);
    this.closeAll(1001, 'room closing');
    this.stopTracking?.();
    await this.unsubscribe?.();
    await this.deps.persistence.flush(this.boardId);
    this.deps.persistence.forget(this.boardId);
    this.awareness.destroy();
    this.doc.destroy();
  }
}
