/**
 * Scripted teammates for the demo. Each bot is a real peer: its own Y.Doc,
 * clientID and awareness, synced over the board's BroadcastChannel exactly
 * like another tab. Their edits arrive as remote updates, so the visitor's
 * undo history (scoped to LOCAL_ORIGIN) never includes them.
 *
 * Only one tab per board runs the bots (a Web Lock elects it), and they can
 * be switched off from the demo banner or the command palette.
 */
import {
  type Bounds,
  type CardData,
  type Point,
  type ShapeData,
  STICKY_COLORS,
  addShape,
  boundsIntersect,
  colorForUser,
  expandBounds,
  getCardsByColumn,
  getCardsMap,
  getColumns,
  getColumnsMap,
  getShapes,
  getShapesMap,
  moveCard,
  shapeBounds,
  trackActivity,
  unionBounds,
  updateShapes,
} from '@corkloom/shared';
import { Awareness } from 'y-protocols/awareness';
import * as Y from 'yjs';
import type { PresenceState } from '../lib/collab/session';
import { activitySink, createComment, workspaceRole } from './backend';
import { mutate, readDb } from './db';
import { botsEnabled, currentUserId, onEvent } from './events';
import { BroadcastPeer, boardChannel } from './provider';

interface BotUser {
  id: string;
  name: string;
  handle: string;
  color: string;
}

const STICKY_TEXT: Record<string, string[]> = {
  leo: ['Cache fare quotes for 10 min?', 'Prefetch the seat map on step 2', 'Measure time-to-pay on 3G', 'Retry payment once, then show help'],
  mia: ['Bigger tap targets on mobile', 'Show baggage fees up front', 'Progress bar: 2 steps, not 4', 'Remember traveller details'],
  default: ['Ship behind a flag first', 'Check the T&Cs copy with legal', 'Add an empty state here', 'Worth a quick user test?'],
};
const MAX_STICKIES_PER_BOT = 3;
const rand = (min: number, max: number) => min + Math.random() * (max - min);
const pick = <T>(items: readonly T[]): T | undefined => items[Math.floor(Math.random() * items.length)];
const ease = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

class Bot {
  private readonly doc = new Y.Doc();
  private readonly awareness = new Awareness(this.doc);
  private readonly peer: BroadcastPeer;
  private readonly origin: { bot: string };
  private readonly stopTracking: () => void;
  private readonly timers = new Set<ReturnType<typeof setTimeout>>();
  private ticker: ReturnType<typeof setInterval> | null = null;
  private ready = false;
  private stopped = false;
  private view: 'kanban' | 'whiteboard';
  private cursor: Point = { x: 400, y: 260 };
  private glide: { from: Point; to: Point; start: number; duration: number; done: () => void } | null = null;
  private busy = false;
  private nextWander = 0;
  private lastViewSwitch = Date.now();
  /** Original positions of shapes this bot has dragged, so they drift around home instead of wandering off. */
  private readonly homes = new Map<string, Point>();

  constructor(
    private readonly boardId: string,
    readonly user: BotUser,
    private readonly index: number,
  ) {
    this.origin = { bot: user.id };
    this.view = index === 0 ? 'whiteboard' : 'kanban';
    this.peer = new BroadcastPeer(boardChannel(boardId), this.doc, this.awareness, { onSyncStep2: () => this.begin() });
    this.stopTracking = trackActivity(this.doc, boardId, activitySink, (o) => (o === this.origin ? user.id : null));
  }

  start(): void {
    this.peer.connect();
  }

  stop(): void {
    if (this.stopped) return;
    this.stopped = true;
    for (const t of this.timers) clearTimeout(t);
    if (this.ticker) clearInterval(this.ticker);
    this.awareness.setLocalState(null);
    this.peer.destroy();
    this.stopTracking();
    this.doc.destroy();
  }

  get hasDoc(): Y.Doc | null {
    return this.ready ? this.doc : null;
  }

  // ----------------------------------------------------------------- loop

  /** Start once we've received the board from a peer (a tab of the visitor). */
  private begin(): void {
    if (this.ready || this.stopped) return;
    if (getColumnsMap(this.doc).size === 0 && getShapesMap(this.doc).size === 0) return;
    this.ready = true;
    const b = this.contentBounds();
    this.cursor = { x: b.x + b.w * rand(0.3, 0.7), y: b.y + b.h * rand(0.3, 0.7) };
    this.publishView();
    this.ticker = setInterval(() => this.tick(), 80);
    this.after(rand(2500, 5000) + this.index * 4000, () => void this.act());
  }

  private after(ms: number, fn: () => void): void {
    const t = setTimeout(() => {
      this.timers.delete(t);
      if (!this.stopped) fn();
    }, ms);
    this.timers.add(t);
  }

  private wait(ms: number): Promise<void> {
    return new Promise((resolve) => this.after(ms, resolve));
  }

  private tick(): void {
    if (this.view !== 'whiteboard') return;
    const now = performance.now();
    if (this.glide) {
      const g = this.glide;
      const t = Math.min(1, (now - g.start) / g.duration);
      const k = ease(t);
      this.setCursor({ x: g.from.x + (g.to.x - g.from.x) * k, y: g.from.y + (g.to.y - g.from.y) * k });
      if (t >= 1) {
        this.glide = null;
        g.done();
      }
    } else if (!this.busy && now > this.nextWander) {
      // Idle: drift between things on the canvas, as if reading them.
      const target = pick(getShapes(this.doc).filter((s) => s.type !== 'arrow' && s.type !== 'draw'));
      const b = target ? shapeBounds(target) : this.contentBounds();
      void this.glideTo({ x: b.x + b.w * rand(0.2, 0.8), y: b.y + b.h * rand(0.3, 0.9) }, rand(1200, 2400));
      this.nextWander = now + rand(2600, 5200);
    }
  }

  private glideTo(to: Point, duration = rand(700, 1300)): Promise<void> {
    return new Promise((done) => {
      this.glide?.done();
      this.glide = { from: { ...this.cursor }, to, start: performance.now(), duration, done };
    });
  }

  private setCursor(p: Point): void {
    this.cursor = p;
    this.awareness.setLocalStateField('cursor', { x: Math.round(p.x), y: Math.round(p.y) });
  }

  private publishView(): void {
    const user = { id: this.user.id, name: this.user.name, color: this.user.color };
    const state: PresenceState =
      this.view === 'whiteboard' ? { user, view: 'whiteboard', cursor: this.cursor, camera: this.camera(), selection: [] } : { user, view: 'kanban', cursor: null, cardId: null, draggingCardId: null };
    this.awareness.setLocalState(state);
  }

  private async act(): Promise<void> {
    if (this.stopped) return;
    this.busy = true;
    try {
      const sinceSwitch = Date.now() - this.lastViewSwitch;
      if (sinceSwitch > rand(50_000, 90_000)) this.switchView();
      else if (this.view === 'whiteboard') await (Math.random() < 0.5 && this.ownStickies().length < MAX_STICKIES_PER_BOT ? this.addSticky() : this.dragShape());
      else await (Math.random() < 0.55 ? this.moveCard() : this.peekCard());
    } finally {
      this.busy = false;
    }
    this.after(rand(14_000, 24_000), () => void this.act());
  }

  private switchView(): void {
    this.view = this.view === 'whiteboard' ? 'kanban' : 'whiteboard';
    this.lastViewSwitch = Date.now();
    this.publishView();
  }

  // -------------------------------------------------------- whiteboard

  private contentBounds(): Bounds {
    const shapes = getShapes(this.doc);
    const byId = new Map(shapes.map((s) => [s.id, s]));
    return unionBounds(shapes.map((s) => shapeBounds(s, byId))) ?? { x: 80, y: 80, w: 700, h: 400 };
  }

  private camera() {
    const b = this.contentBounds();
    const w = 1280;
    const h = 720;
    const zoom = Math.min(1, w / (b.w + 240), h / (b.h + 240));
    return { x: b.x + b.w / 2 - w / 2 / zoom, y: b.y + b.h / 2 - h / 2 / zoom, zoom, w, h };
  }

  /** Shapes and cards the visitor (or anyone else) is touching right now. */
  private busyByOthers(): { shapes: Set<string>; cards: Set<string> } {
    const shapes = new Set<string>();
    const cards = new Set<string>();
    this.awareness.getStates().forEach((s, id) => {
      if (id === this.doc.clientID) return;
      const st = s as PresenceState;
      for (const sel of st.selection ?? []) shapes.add(sel);
      if (st.cardId) cards.add(st.cardId);
      if (st.draggingCardId) cards.add(st.draggingCardId);
    });
    return { shapes, cards };
  }

  private ownStickies(): ShapeData[] {
    return getShapes(this.doc).filter((s) => s.type === 'sticky' && s.createdBy === this.user.id);
  }

  private freeSpot(w: number, h: number): Point {
    const shapes = getShapes(this.doc);
    const byId = new Map(shapes.map((s) => [s.id, s]));
    const taken = shapes.map((s) => expandBounds(shapeBounds(s, byId), 24));
    const b = this.contentBounds();
    for (let i = 0; i < 40; i++) {
      // Inside (or just around) the existing content, so it lands where people are looking.
      const spot = { x: rand(b.x - 40, b.x + b.w - w * 0.5), y: rand(b.y + b.h * 0.3, b.y + b.h + 40 - h * 0.5), w, h };
      if (!taken.some((t) => boundsIntersect(t, spot))) return spot;
    }
    return { x: b.x + b.w + 60, y: b.y + rand(0, Math.max(0, b.h - h)) };
  }

  private async addSticky(): Promise<void> {
    const spot = this.freeSpot(180, 150);
    await this.glideTo({ x: spot.x + 20, y: spot.y + 20 });
    await this.wait(350);
    if (this.stopped) return;
    const used = new Set(getShapes(this.doc).map((s) => s.text));
    const pool = STICKY_TEXT[this.user.handle] ?? STICKY_TEXT.default!;
    const text = pick(pool.filter((t) => !used.has(t))) ?? pick(pool)!;
    const id = addShape(
      this.doc,
      { type: 'sticky', x: Math.round(spot.x), y: Math.round(spot.y), w: 180, h: 150, fill: pick(STICKY_COLORS)!, text, fontSize: 17, createdBy: this.user.id },
      this.origin,
    );
    this.awareness.setLocalStateField('selection', [id]);
    await this.glideTo({ x: spot.x + 120, y: spot.y + 110 }, 900);
    await this.wait(900);
    this.awareness.setLocalStateField('selection', []);
  }

  private async dragShape(): Promise<void> {
    const avoid = this.busyByOthers().shapes;
    // Only sticky notes: shuffling the flow-chart boxes would leave the diagram messy.
    const movable = getShapes(this.doc).filter((s) => s.type === 'sticky' && !avoid.has(s.id));
    const own = movable.filter((s) => s.createdBy === this.user.id);
    const shape = (Math.random() < 0.6 && pick(own)) || pick(movable);
    if (!shape) return;
    const home = this.homes.get(shape.id) ?? { x: shape.x, y: shape.y };
    this.homes.set(shape.id, home);
    // A short drag that stays within ~110px of where the shape started.
    const tx = home.x + rand(-110, 110);
    const ty = home.y + rand(-70, 70);
    const grab = { x: shape.x + shape.w * rand(0.3, 0.7), y: shape.y + shape.h * rand(0.3, 0.7) };
    await this.glideTo(grab);
    if (this.stopped) return;
    this.awareness.setLocalStateField('selection', [shape.id]);
    await this.wait(250);
    const steps = 14;
    for (let i = 1; i <= steps && !this.stopped; i++) {
      const k = ease(i / steps);
      const x = Math.round(shape.x + (tx - shape.x) * k);
      const y = Math.round(shape.y + (ty - shape.y) * k);
      if (!getShapesMap(this.doc).has(shape.id)) break;
      updateShapes(this.doc, { [shape.id]: { x, y } }, this.origin);
      this.setCursor({ x: grab.x + (x - shape.x), y: grab.y + (y - shape.y) });
      await this.wait(70);
    }
    await this.wait(500);
    this.awareness.setLocalStateField('selection', []);
  }

  // ------------------------------------------------------------ kanban

  private pickCard(): { card: CardData; columnIndex: number } | null {
    const avoid = this.busyByOthers().cards;
    const columns = getColumns(this.doc);
    const byColumn = getCardsByColumn(this.doc);
    const options = columns.flatMap((c, columnIndex) => (byColumn.get(c.id) ?? []).filter((card) => !avoid.has(card.id)).map((card) => ({ card, columnIndex })));
    return pick(options) ?? null;
  }

  private async peekCard(): Promise<void> {
    const choice = this.pickCard();
    if (!choice) return;
    this.awareness.setLocalStateField('cardId', choice.card.id);
    await this.wait(rand(3500, 6000));
    this.awareness.setLocalStateField('cardId', null);
  }

  private async moveCard(): Promise<void> {
    const choice = this.pickCard();
    const columns = getColumns(this.doc);
    if (!choice || columns.length < 2) return;
    const { card, columnIndex } = choice;
    const step = columnIndex === 0 ? 1 : columnIndex === columns.length - 1 ? -1 : Math.random() < 0.6 ? 1 : -1;
    const target = columns[columnIndex + step]!;
    this.awareness.setLocalStateField('draggingCardId', card.id);
    await this.wait(1400);
    if (this.stopped || !getCardsMap(this.doc).has(card.id) || this.busyByOthers().cards.has(card.id)) {
      this.awareness.setLocalStateField('draggingCardId', null);
      return;
    }
    const inTarget = getCardsByColumn(this.doc).get(target.id) ?? [];
    moveCard(this.doc, card.id, target.id, Math.random() < 0.5 ? 0 : inTarget.length, this.origin);
    await this.wait(300);
    this.awareness.setLocalStateField('draggingCardId', null);
  }
}

// ------------------------------------------------------------------ runner

const PREFERRED = ['leo', 'mia', 'ava'];

/** Up to two editors of the board's workspace, other than the visitor (Leo and Mia for Ava). */
function pickBotUsers(boardId: string): BotUser[] {
  const db = readDb();
  const board = db.boards.find((b) => b.id === boardId);
  const me = currentUserId();
  if (!board || !me) return [];
  const rank = (handle: string) => (PREFERRED.includes(handle) ? PREFERRED.indexOf(handle) : PREFERRED.length);
  return db.members
    .filter((m) => m.workspaceId === board.workspaceId && m.userId !== me && m.role !== 'viewer')
    .map((m) => db.users.find((u) => u.id === m.userId))
    .filter((u): u is NonNullable<typeof u> => !!u && PREFERRED.includes(u.handle))
    .sort((a, b) => rank(a.handle) - rank(b.handle))
    .slice(0, 2)
    .map((u) => ({ id: u.id, name: u.name, handle: u.handle, color: colorForUser(u.id) }));
}

/** Once per visitor, a bot @mentions them in a comment so notifications show up live. */
async function mentionVisitor(boardId: string, bots: Bot[]): Promise<void> {
  const db = readDb();
  const me = db.users.find((u) => u.id === currentUserId());
  const board = db.boards.find((b) => b.id === boardId);
  const bot = bots.find((b) => b.user.handle === 'mia') ?? bots[0];
  const doc = bot?.hasDoc;
  if (db.flags.botMention || !me || !board || !bot || !doc || !workspaceRole(db, board.workspaceId, me.id)) return;
  const cards: CardData[] = [...getCardsByColumn(doc).values()].flat();
  // A card the two of them share (the checkout redesign for Ava and Mia), else one of the visitor's.
  const card =
    cards.find((c) => c.assignees.includes(me.id) && c.assignees.includes(bot.user.id)) ?? cards.find((c) => c.assignees.includes(me.id)) ?? cards[0];
  if (!card) return;
  mutate((d) => {
    d.flags.botMention = true;
  });
  await createComment(boardId, card.id, bot.user.id, `@${me.handle} I added a few notes on the whiteboard. Could you take a look when you have a minute?`).catch(() => undefined);
}

/**
 * Run the bots for a board while this tab holds the board's bot lock.
 * Returns a function that stops them (and releases the lock).
 */
export function runBots(boardId: string): () => void {
  let stopped = false;
  let release: (() => void) | null = null;
  const abort = new AbortController();

  const run = async () => {
    if (stopped) return;
    let bots: Bot[] = [];
    const sync = () => {
      const want = botsEnabled() && !stopped;
      if (want && bots.length === 0) {
        bots = pickBotUsers(boardId).map((u, i) => new Bot(boardId, u, i));
        for (const b of bots) b.start();
      } else if (!want && bots.length > 0) {
        for (const b of bots) b.stop();
        bots = [];
      }
    };
    sync();
    const off = onEvent((e) => e.type === 'bots' && sync());
    const mention = setTimeout(() => void mentionVisitor(boardId, bots), 45_000);
    // Closing this tab: say goodbye now, so another tab can take over without a ghost cursor.
    const onPageHide = () => release?.();
    window.addEventListener('pagehide', onPageHide);
    await new Promise<void>((resolve) => (release = resolve));
    window.removeEventListener('pagehide', onPageHide);
    clearTimeout(mention);
    off();
    for (const b of bots) b.stop();
  };

  if (navigator.locks) navigator.locks.request(`corkloom-demo:bots:${boardId}`, { signal: abort.signal }, run).catch(() => undefined);
  else void run();

  return () => {
    stopped = true;
    abort.abort();
    release?.();
  };
}

/** The bots the signed-in visitor gets on the seeded boards (for the banner's label). */
export function botPeople(me: string | null): { id: string; name: string; color: string }[] {
  const db = readDb();
  return PREFERRED.map((handle) => db.users.find((u) => u.handle === handle))
    .filter((u): u is NonNullable<typeof u> => !!u && u.id !== me)
    .slice(0, 2)
    .map((u) => ({ id: u.id, name: u.name, color: colorForUser(u.id) }));
}
