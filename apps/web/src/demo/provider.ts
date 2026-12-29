/**
 * Client-side sync for the demo: y-protocols (sync + awareness) over a
 * BroadcastChannel, so every tab of the browser, and the scripted bot
 * collaborators, are peers editing one CRDT document.
 */
import { LOCAL_ORIGIN, trackActivity } from '@corkloom/shared';
import * as decoding from 'lib0/decoding';
import * as encoding from 'lib0/encoding';
import { ObservableV2 } from 'lib0/observable';
import { Awareness, applyAwarenessUpdate, encodeAwarenessUpdate, removeAwarenessStates } from 'y-protocols/awareness';
import * as syncProtocol from 'y-protocols/sync';
import * as Y from 'yjs';
import type { SyncProvider } from '../lib/collab/session';
import { activitySink, myBoardRole } from './backend';
import { runBots } from './bots';
import { currentUserId, onEvent } from './events';
import { type Replica, acquireReplica, releaseReplica } from './replicas';

const MESSAGE_SYNC = 0;
const MESSAGE_AWARENESS = 1;
const MESSAGE_QUERY_AWARENESS = 3;

export const boardChannel = (boardId: string) => `corkloom-demo:board:${boardId}`;

/**
 * One peer on a board's channel: the same message types as the WebSocket
 * protocol, broadcast to every other peer instead of a server.
 */
export class BroadcastPeer {
  private bc: BroadcastChannel | null = null;

  constructor(
    private readonly channelName: string,
    readonly doc: Y.Doc,
    readonly awareness: Awareness,
    private readonly opts: { readOnly?: boolean; onSyncStep2?: () => void } = {},
  ) {
    doc.on('update', this.onDocUpdate);
    awareness.on('update', this.onAwarenessUpdate);
  }

  get connected(): boolean {
    return this.bc !== null;
  }

  connect(): void {
    if (this.bc) return;
    this.bc = new BroadcastChannel(this.channelName);
    this.bc.onmessage = (e: MessageEvent<Uint8Array>) => this.receive(e.data);
    // Initial sync: our state vector (peers answer with what we lack), plus our
    // whole state so peers pick up anything we edited while disconnected.
    this.send((enc) => {
      encoding.writeVarUint(enc, MESSAGE_SYNC);
      syncProtocol.writeSyncStep1(enc, this.doc);
    });
    this.send((enc) => {
      encoding.writeVarUint(enc, MESSAGE_SYNC);
      syncProtocol.writeSyncStep2(enc, this.doc);
    });
    this.send((enc) => encoding.writeVarUint(enc, MESSAGE_QUERY_AWARENESS));
    this.sendOwnAwareness();
  }

  disconnect(): void {
    if (!this.bc) return;
    // Tell peers we left, then forget everyone else's presence.
    this.send((enc) => {
      encoding.writeVarUint(enc, MESSAGE_AWARENESS);
      encoding.writeVarUint8Array(enc, encodeAwarenessUpdate(this.awareness, [this.doc.clientID], new Map()));
    });
    const others = [...this.awareness.getStates().keys()].filter((id) => id !== this.doc.clientID);
    removeAwarenessStates(this.awareness, others, this);
    this.bc.close();
    this.bc = null;
  }

  destroy(): void {
    this.disconnect();
    this.doc.off('update', this.onDocUpdate);
    this.awareness.off('update', this.onAwarenessUpdate);
  }

  private send(write: (enc: encoding.Encoder) => void): void {
    if (!this.bc) return;
    const enc = encoding.createEncoder();
    write(enc);
    this.bc.postMessage(encoding.toUint8Array(enc));
  }

  private sendOwnAwareness(): void {
    if (this.awareness.getLocalState() === null) return;
    this.send((enc) => {
      encoding.writeVarUint(enc, MESSAGE_AWARENESS);
      encoding.writeVarUint8Array(enc, encodeAwarenessUpdate(this.awareness, [this.doc.clientID]));
    });
  }

  private receive(data: Uint8Array): void {
    const decoder = decoding.createDecoder(data);
    switch (decoding.readVarUint(decoder)) {
      case MESSAGE_SYNC: {
        const enc = encoding.createEncoder();
        encoding.writeVarUint(enc, MESSAGE_SYNC);
        const type = syncProtocol.readSyncMessage(decoder, enc, this.doc, this);
        if (type === syncProtocol.messageYjsSyncStep2) this.opts.onSyncStep2?.();
        // A SyncStep1 from a peer produces our SyncStep2 reply (viewers answer too,
        // so a newly joined peer gets the board; their own edits never leave the tab).
        if (encoding.length(enc) > 1) this.bc?.postMessage(encoding.toUint8Array(enc));
        break;
      }
      case MESSAGE_AWARENESS:
        applyAwarenessUpdate(this.awareness, decoding.readVarUint8Array(decoder), this);
        break;
      case MESSAGE_QUERY_AWARENESS:
        this.sendOwnAwareness();
        break;
    }
  }

  private readonly onDocUpdate = (update: Uint8Array, origin: unknown) => {
    if (origin === this || !this.bc) return;
    // Viewers' edits never leave the tab (the real server drops them too).
    if (this.opts.readOnly && origin === LOCAL_ORIGIN) return;
    this.send((enc) => {
      encoding.writeVarUint(enc, MESSAGE_SYNC);
      syncProtocol.writeUpdate(enc, update);
    });
  };

  private readonly onAwarenessUpdate = ({ added, updated, removed }: { added: number[]; updated: number[]; removed: number[] }, origin: unknown) => {
    if (origin === this) return;
    // Only announce our own presence; peers announce theirs.
    const own = [...added, ...updated, ...removed].filter((id) => id === this.doc.clientID);
    if (own.length === 0) return;
    this.send((enc) => {
      encoding.writeVarUint(enc, MESSAGE_AWARENESS);
      encoding.writeVarUint8Array(enc, encodeAwarenessUpdate(this.awareness, own));
    });
  };
}

interface ProviderEvents {
  status: (event: { status: string }) => void;
  sync: (synced: boolean) => void;
  'connection-close': (event: CloseEvent | null) => void;
}

/**
 * Drop-in for y-websocket's provider in the demo build. "Connected" means
 * linked to the board's server replica (IndexedDB) and to the other peers
 * on the BroadcastChannel; disconnect() is the Work offline toggle.
 */
export class DemoProvider extends ObservableV2<ProviderEvents> implements SyncProvider {
  readonly awareness: Awareness;
  private readonly peer: BroadcastPeer;
  private readonly replica: Replica;
  private readonly readOnly: boolean;
  private readonly linkOrigin = { demoLink: true };
  private linked = false;
  private wantConnected = false;
  private destroyed = false;
  private readonly cleanups: (() => void)[] = [];

  constructor(
    readonly boardId: string,
    readonly doc: Y.Doc,
  ) {
    super();
    const me = currentUserId();
    this.readOnly = myBoardRole(boardId) === 'viewer';
    this.awareness = new Awareness(doc);
    this.peer = new BroadcastPeer(boardChannel(boardId), doc, this.awareness, { readOnly: this.readOnly });
    this.replica = acquireReplica(boardId);

    // The server derives the activity feed from authenticated edits; here each
    // tab attributes its own user's edits (undo/redo included).
    this.cleanups.push(trackActivity(doc, boardId, activitySink, (origin) => (origin === LOCAL_ORIGIN || origin instanceof Y.UndoManager ? me : null)));
    this.cleanups.push(runBots(boardId));
    this.cleanups.push(
      onEvent((e) => {
        if (e.type === 'board-deleted' && e.boardId === boardId) this.emit('connection-close', [new CloseEvent('close', { code: 4004, reason: 'board deleted' })]);
      }),
    );
    window.addEventListener('pagehide', this.onPageHide);
    this.connect();
  }

  private readonly onPageHide = () => {
    removeAwarenessStates(this.awareness, [this.doc.clientID], 'window unload');
  };

  connect(): void {
    if (this.wantConnected || this.destroyed) return;
    this.wantConnected = true;
    // Async like a socket: the session attaches its listeners first.
    queueMicrotask(() => this.emit('status', [{ status: 'connecting' }]));
    void this.replica.ready.then((exists) => {
      if (!this.wantConnected || this.destroyed) return;
      if (!exists) {
        this.emit('connection-close', [new CloseEvent('close', { code: 4004, reason: 'board not found' })]);
        return;
      }
      this.link();
      this.peer.connect();
      this.emit('status', [{ status: 'connected' }]);
      this.emit('sync', [true]);
    });
  }

  disconnect(): void {
    if (!this.wantConnected) return;
    this.wantConnected = false;
    this.unlink();
    this.peer.disconnect();
    this.emit('status', [{ status: 'disconnected' }]);
    this.emit('sync', [false]);
    this.emit('connection-close', [null]);
  }

  /** Exchange what each side lacks, then mirror updates both ways (the initial sync exchange, minus the network). */
  private link(): void {
    if (this.linked) return;
    this.linked = true;
    const server = this.replica.doc;
    Y.applyUpdate(this.doc, Y.encodeStateAsUpdate(server, Y.encodeStateVector(this.doc)), this.linkOrigin);
    if (!this.readOnly) Y.applyUpdate(server, Y.encodeStateAsUpdate(this.doc, Y.encodeStateVector(server)), this.linkOrigin);
    this.doc.on('update', this.toServer);
    server.on('update', this.fromServer);
  }

  private unlink(): void {
    if (!this.linked) return;
    this.linked = false;
    this.doc.off('update', this.toServer);
    this.replica.doc.off('update', this.fromServer);
  }

  private readonly toServer = (update: Uint8Array, origin: unknown) => {
    if (origin === this.linkOrigin || (this.readOnly && origin === LOCAL_ORIGIN)) return;
    Y.applyUpdate(this.replica.doc, update, this.linkOrigin);
  };

  private readonly fromServer = (update: Uint8Array, origin: unknown) => {
    if (origin !== this.linkOrigin) Y.applyUpdate(this.doc, update, this.linkOrigin);
  };

  override destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    window.removeEventListener('pagehide', this.onPageHide);
    for (const c of this.cleanups.splice(0)) c();
    this.awareness.setLocalState(null);
    this.unlink();
    this.peer.destroy();
    releaseReplica(this.boardId);
    super.destroy();
  }
}
