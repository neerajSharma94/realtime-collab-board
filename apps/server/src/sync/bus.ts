import { Redis } from 'ioredis';
import * as decoding from 'lib0/decoding';
import * as encoding from 'lib0/encoding';

type Handler = (payload: Uint8Array) => void;

/**
 * Redis pub/sub fan-out shared by every room on this instance.
 *
 * One subscriber connection per process, multiplexed over channels with
 * reference-counted handlers. Every message is framed with the publishing
 * instance's id so an instance can ignore its own echoes.
 */
export class RedisBus {
  readonly pub: Redis;
  private readonly sub: Redis;
  private readonly handlers = new Map<string, Set<Handler>>();

  constructor(
    url: string,
    private readonly instanceId: string,
  ) {
    this.pub = new Redis(url, { maxRetriesPerRequest: 3, lazyConnect: false });
    this.sub = new Redis(url, { maxRetriesPerRequest: null });
    this.sub.on('messageBuffer', (channelBuf: Buffer, message: Buffer) => {
      const channel = channelBuf.toString();
      const set = this.handlers.get(channel);
      if (!set || set.size === 0) return;
      const decoder = decoding.createDecoder(new Uint8Array(message.buffer, message.byteOffset, message.byteLength));
      const sender = decoding.readVarString(decoder);
      const echo = decoding.readUint8(decoder) === 1;
      if (sender === this.instanceId && !echo) return;
      const payload = decoding.readVarUint8Array(decoder);
      for (const h of set) h(payload);
    });
  }

  async subscribe(channel: string, handler: Handler): Promise<() => Promise<void>> {
    let set = this.handlers.get(channel);
    if (!set) {
      set = new Set();
      this.handlers.set(channel, set);
      await this.sub.subscribe(channel);
    }
    set.add(handler);
    return async () => {
      const s = this.handlers.get(channel);
      if (!s) return;
      s.delete(handler);
      if (s.size === 0) {
        this.handlers.delete(channel);
        await this.sub.unsubscribe(channel).catch(() => undefined);
      }
    };
  }

  /**
   * Publish to all instances. With `echo: false` (default, used for room
   * traffic) this instance's own subscribers skip the message because the
   * room already applied it locally.
   */
  publish(channel: string, payload: Uint8Array, echo = false): Promise<number> {
    const encoder = encoding.createEncoder();
    encoding.writeVarString(encoder, this.instanceId);
    encoding.writeUint8(encoder, echo ? 1 : 0);
    encoding.writeVarUint8Array(encoder, payload);
    return this.pub.publish(channel, Buffer.from(encoding.toUint8Array(encoder)));
  }

  /** Publish JSON to every subscriber, including this instance's. */
  publishJson(channel: string, value: unknown): Promise<number> {
    return this.publish(channel, new TextEncoder().encode(JSON.stringify(value)), true);
  }

  async close(): Promise<void> {
    this.handlers.clear();
    await Promise.allSettled([this.sub.quit(), this.pub.quit()]);
  }
}

export const roomChannel = (boardId: string) => `rcb:room:${boardId}`;
export const userChannel = (userId: string) => `rcb:user:${userId}`;
export const presenceKey = (boardId: string) => `rcb:presence:${boardId}`;
