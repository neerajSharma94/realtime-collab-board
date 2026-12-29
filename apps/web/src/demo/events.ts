/**
 * Cross-tab plumbing for the demo: who is signed in, settings, and a small
 * event bus (BroadcastChannel) standing in for Redis pub/sub and the
 * server-sent event stream.
 */
import type { Notification, StreamEvent } from '@corkloom/shared';
import { PREFIX } from './db';

// ------------------------------------------------------------------ session

const USER_KEY = `${PREFIX}user`;
const SIGNED_OUT_KEY = `${PREFIX}signed-out`;
export const DEFAULT_USER_ID = '5ceeed9b-525b-4739-a88b-86ed81e765d2'; // Ava Lindqvist (owner)

/**
 * The signed-in user. Each tab pins its own identity in sessionStorage, so
 * two tabs can be two different people; new tabs start as the last choice.
 */
export function currentUserId(): string | null {
  return sessionStorage.getItem(USER_KEY) ?? localStorage.getItem(USER_KEY);
}

export function signIn(userId: string): void {
  sessionStorage.setItem(USER_KEY, userId);
  localStorage.setItem(USER_KEY, userId);
  localStorage.removeItem(SIGNED_OUT_KEY);
  dispatch({ type: 'session' });
}

export function signOut(): void {
  sessionStorage.removeItem(USER_KEY);
  localStorage.removeItem(USER_KEY);
  localStorage.setItem(SIGNED_OUT_KEY, '1');
  dispatch({ type: 'session' });
}

/** No login wall: first-time visitors are signed in as the workspace owner. */
export function ensureSignedIn(): void {
  const id = currentUserId();
  if (id) sessionStorage.setItem(USER_KEY, id);
  else if (!localStorage.getItem(SIGNED_OUT_KEY)) signIn(DEFAULT_USER_ID);
}

// ----------------------------------------------------------------- settings

const BOTS_KEY = `${PREFIX}bots`;
const BANNER_KEY = `${PREFIX}banner-dismissed`;

export const botsEnabled = (): boolean => localStorage.getItem(BOTS_KEY) !== 'off';
export function setBotsEnabled(on: boolean): void {
  localStorage.setItem(BOTS_KEY, on ? 'on' : 'off');
  emit({ type: 'bots', on });
}

export const bannerDismissed = (): boolean => localStorage.getItem(BANNER_KEY) === '1';
export function setBannerDismissed(dismissed: boolean): void {
  if (dismissed) localStorage.setItem(BANNER_KEY, '1');
  else localStorage.removeItem(BANNER_KEY);
  emit({ type: 'banner' });
}

// ---------------------------------------------------------------- event bus

export type DemoEvent =
  | { type: 'notification'; userId: string; notification: Notification }
  | { type: 'board-deleted'; boardId: string }
  | { type: 'bots'; on: boolean }
  | { type: 'banner' }
  /** This tab signed in or out (not broadcast: each tab has its own session). */
  | { type: 'session' }
  | { type: 'reset' };

const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(`${PREFIX}events`);
const listeners = new Set<(e: DemoEvent) => void>();
const dispatch = (e: DemoEvent) => {
  for (const l of listeners) l(e);
};
if (channel) channel.onmessage = (msg: MessageEvent<DemoEvent>) => dispatch(msg.data);

/** Deliver to this tab and every other tab of the demo. */
export function emit(event: DemoEvent): void {
  channel?.postMessage(event);
  dispatch(event);
}

export function onEvent(listener: (e: DemoEvent) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

// ------------------------------------------------------- server-sent events

/**
 * Replaces `EventSource` for `/api/stream`: forwards the signed-in user's
 * notifications from the event bus, in the same wire format as the server.
 */
export class DemoEventSource extends EventTarget {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSED = 2;
  readonly CONNECTING = 0;
  readonly OPEN = 1;
  readonly CLOSED = 2;
  readonly withCredentials = false;
  readyState = 1;
  onopen: ((e: Event) => void) | null = null;
  onmessage: ((e: MessageEvent) => void) | null = null;
  onerror: ((e: Event) => void) | null = null;
  private readonly off: () => void;

  constructor(readonly url: string) {
    super();
    this.off = onEvent((e) => {
      if (e.type !== 'notification' || e.userId !== currentUserId()) return;
      const msg = new MessageEvent('message', { data: JSON.stringify({ type: 'notification', notification: e.notification } satisfies StreamEvent) });
      this.onmessage?.(msg);
      this.dispatchEvent(msg);
    });
  }

  close(): void {
    this.readyState = 2;
    this.off();
  }
}
