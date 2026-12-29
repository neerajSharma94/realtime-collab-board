/**
 * Storage for the in-browser demo backend. Plays the part of Postgres for the
 * REST data: a JSON document in localStorage, shared by every tab of the
 * origin. Board documents (the Yjs "server" replicas) live in IndexedDB, see
 * replicas.ts.
 */
import type { ActivityType, Role, Version } from '@corkloom/shared';
import { fromBase64, toBase64 } from 'lib0/buffer';

export interface DbUser {
  id: string;
  name: string;
  email: string;
  handle: string;
  passwordHash: string;
}
export interface DbWorkspace {
  id: string;
  name: string;
  createdBy: string;
  createdAt: string;
}
export interface DbMember {
  workspaceId: string;
  userId: string;
  role: Role;
}
export interface DbBoard {
  id: string;
  workspaceId: string;
  name: string;
  description: string;
  template: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}
export interface DbComment {
  id: string;
  boardId: string;
  cardId: string;
  authorId: string;
  body: string;
  mentions: string[];
  createdAt: string;
}
export interface DbNotification {
  id: string;
  userId: string;
  type: 'mention' | 'comment' | 'member_added';
  boardId: string | null;
  cardId: string | null;
  actorId: string;
  preview: string;
  readAt: string | null;
  createdAt: string;
}
export interface DbActivity {
  id: number;
  boardId: string;
  actorId: string | null;
  type: ActivityType;
  payload: Record<string, unknown>;
  createdAt: string;
}
export interface DbVersion {
  id: string;
  boardId: string;
  name: string;
  kind: Version['kind'];
  stats: Version['stats'];
  sizeBytes: number;
  createdBy: string | null;
  createdAt: string;
}

export interface DemoDb {
  schema: 1;
  users: DbUser[];
  workspaces: DbWorkspace[];
  members: DbMember[];
  boards: DbBoard[];
  comments: DbComment[];
  notifications: DbNotification[];
  activity: DbActivity[];
  versions: DbVersion[];
  nextActivityId: number;
  /** One-off events that already happened (e.g. the bot's @mention). */
  flags: Record<string, boolean>;
}

/** Every key the demo writes starts with this, so a reset can find them all. */
export const PREFIX = 'corkloom-demo:';
const DB_KEY = `${PREFIX}db`;
const seedKey = (boardId: string) => `${PREFIX}seed:${boardId}`;
const versionKey = (id: string) => `${PREFIX}version:${id}`;

export function hasDb(): boolean {
  return localStorage.getItem(DB_KEY) !== null;
}

export function readDb(): DemoDb {
  const raw = localStorage.getItem(DB_KEY);
  if (!raw) throw new Error('Demo data is missing');
  return JSON.parse(raw) as DemoDb;
}

export function writeDb(db: DemoDb): void {
  localStorage.setItem(DB_KEY, JSON.stringify(db));
}

/** Read-modify-write. localStorage is synchronous, so this is atomic within a tab. */
export function mutate<T>(fn: (db: DemoDb) => T): T {
  const db = readDb();
  const result = fn(db);
  writeDb(db);
  return result;
}

/** The initial Yjs state of a board (what the server would have stored on creation). */
export function saveSeed(boardId: string, update: Uint8Array): void {
  localStorage.setItem(seedKey(boardId), toBase64(update));
}
export function loadSeed(boardId: string): Uint8Array | null {
  const raw = localStorage.getItem(seedKey(boardId));
  return raw ? fromBase64(raw) : null;
}
export function deleteSeed(boardId: string): void {
  localStorage.removeItem(seedKey(boardId));
}

export function saveVersionState(id: string, state: Uint8Array): void {
  localStorage.setItem(versionKey(id), toBase64(state));
}
export function loadVersionState(id: string): Uint8Array | null {
  const raw = localStorage.getItem(versionKey(id));
  return raw ? fromBase64(raw) : null;
}
export function deleteVersionState(id: string): void {
  localStorage.removeItem(versionKey(id));
}

export const uuid = (): string => crypto.randomUUID();

export async function hashPassword(password: string): Promise<string> {
  // Only ever stored in this browser; hashed anyway in case someone types a real password.
  if (!crypto.subtle) return `plain:${password}`;
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`corkloom-demo:${password}`));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
