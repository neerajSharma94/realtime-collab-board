import type { AddressInfo } from 'node:net';
import pg from 'pg';
import { WebSocket } from 'ws';
import { WebsocketProvider } from 'y-websocket';
import * as Y from 'yjs';
import { type CorkloomServer, createServer } from '../src/app.js';
import { loadConfig } from '../src/config.js';

export const TEST_DB_URL = process.env.TEST_DATABASE_URL ?? 'postgres://corkloom:corkloom@localhost:5435/corkloom_test';
export const TEST_REDIS_URL = process.env.TEST_REDIS_URL ?? 'redis://localhost:6381/1';
export const ORIGIN = 'http://localhost:3300';

/** Create the test database if needed and empty every table. */
export async function resetDatabase(): Promise<void> {
  const url = new URL(TEST_DB_URL);
  const dbName = url.pathname.slice(1);
  const adminUrl = new URL(TEST_DB_URL);
  adminUrl.pathname = '/postgres';
  const admin = new pg.Client({ connectionString: adminUrl.toString() });
  await admin.connect();
  const exists = await admin.query('select 1 from pg_database where datname = $1', [dbName]);
  if (!exists.rowCount) await admin.query(`create database "${dbName}"`);
  await admin.end();

  const client = new pg.Client({ connectionString: TEST_DB_URL });
  await client.connect();
  const tables = await client.query<{ tablename: string }>(
    "select tablename from pg_tables where schemaname = 'public' and tablename <> 'schema_migrations'",
  );
  if (tables.rowCount) {
    await client.query(`truncate ${tables.rows.map((t) => `"${t.tablename}"`).join(', ')} restart identity cascade`);
  }
  await client.end();
}

export interface TestServer {
  server: CorkloomServer;
  url: string;
  wsUrl: string;
  close: () => Promise<void>;
}

export async function startServer(overrides: Record<string, string> = {}): Promise<TestServer> {
  const config = loadConfig({
    NODE_ENV: 'test',
    HOST: '127.0.0.1',
    PORT: '0',
    DATABASE_URL: TEST_DB_URL,
    REDIS_URL: TEST_REDIS_URL,
    ALLOWED_ORIGINS: ORIGIN,
    LOG_LEVEL: 'silent',
    ROOM_IDLE_MS: '50',
    PERSIST_DEBOUNCE_MS: '10',
    RATE_LIMIT_AUTH: '1000',
    SEED_DEMO: 'false',
    ...overrides,
  });
  const server = await createServer(config, { logger: false });
  await server.listen();
  const { port } = server.app.server.address() as AddressInfo;
  return {
    server,
    url: `http://127.0.0.1:${port}`,
    wsUrl: `ws://127.0.0.1:${port}/ws/boards`,
    close: () => server.close(),
  };
}

/** Minimal API client with a cookie jar. */
export class ApiClient {
  cookie = '';
  user: { id: string; name: string; handle: string } | null = null;

  constructor(readonly baseUrl: string) {}

  async request<T = unknown>(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<{ status: number; body: T }> {
    const res = await fetch(this.baseUrl + path, {
      method,
      headers: {
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(this.cookie ? { cookie: this.cookie } : {}),
        origin: ORIGIN,
        ...headers,
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const setCookie = res.headers.get('set-cookie');
    if (setCookie) this.cookie = setCookie.split(';')[0]!;
    const text = await res.text();
    let parsed: unknown = text;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      /* binary or plain */
    }
    return { status: res.status, body: parsed as T };
  }

  get<T = unknown>(path: string) {
    return this.request<T>('GET', path);
  }
  post<T = unknown>(path: string, body: unknown = {}) {
    return this.request<T>('POST', path, body);
  }

  async register(name: string, email: string, password = 'password123'): Promise<this> {
    const res = await this.post<{ user: ApiClient['user'] }>('/api/auth/register', { name, email, password });
    if (res.status !== 201) throw new Error(`register failed: ${res.status} ${JSON.stringify(res.body)}`);
    this.user = res.body.user;
    return this;
  }
}

/** Register an owner with a workspace + board and members with the given roles. */
export async function setupBoard(baseUrl: string, template = 'blank') {
  const owner = await new ApiClient(baseUrl).register('Olivia Owner', `owner-${Date.now()}-${Math.random()}@test.dev`);
  const editor = await new ApiClient(baseUrl).register('Eddie Editor', `editor-${Date.now()}-${Math.random()}@test.dev`);
  const viewer = await new ApiClient(baseUrl).register('Vera Viewer', `viewer-${Date.now()}-${Math.random()}@test.dev`);
  const outsider = await new ApiClient(baseUrl).register('Oscar Outsider', `outsider-${Date.now()}-${Math.random()}@test.dev`);
  const ws = await owner.post<{ workspace: { id: string } }>('/api/workspaces', { name: 'Test workspace' });
  const workspaceId = ws.body.workspace.id;
  for (const [client, role] of [
    [editor, 'editor'],
    [viewer, 'viewer'],
  ] as const) {
    const meRes = await client.get<{ user: { email: string } }>('/api/auth/me');
    const res = await owner.post(`/api/workspaces/${workspaceId}/members`, { email: meRes.body.user.email, role });
    if (res.status !== 201) throw new Error(`add member failed ${res.status}`);
  }
  const board = await owner.post<{ board: { id: string } }>(`/api/workspaces/${workspaceId}/boards`, { name: 'Test board', template });
  return { owner, editor, viewer, outsider, workspaceId, boardId: board.body.board.id };
}

/** Connect a y-websocket client (the same client library the web app uses) as `client`. */
export function connect(wsUrl: string, boardId: string, client: ApiClient | null, opts: { origin?: string } = {}) {
  const doc = new Y.Doc();
  const cookie = client?.cookie;
  class AuthedWebSocket extends WebSocket {
    constructor(url: string | URL, protocols?: string | string[]) {
      super(url, protocols, { headers: { ...(cookie ? { cookie } : {}), origin: opts.origin ?? ORIGIN } });
    }
  }
  const provider = new WebsocketProvider(wsUrl, boardId, doc, {
    WebSocketPolyfill: AuthedWebSocket as unknown as typeof globalThis.WebSocket,
    disableBc: true,
    maxBackoffTime: 200,
  });
  if (client?.user) provider.awareness.setLocalStateField('user', { id: client.user.id, name: client.user.name });
  const close = () => {
    provider.destroy();
    doc.destroy();
  };
  return { doc, provider, close };
}

export async function waitFor(predicate: () => boolean | Promise<boolean>, timeoutMs = 5000, label = 'condition'): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await predicate()) return;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error(`timed out waiting for ${label}`);
}

export const synced = (p: WebsocketProvider) => waitFor(() => p.synced, 5000, 'provider sync');

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Raw WebSocket handshake result: resolves with the HTTP status on rejection, or 101. */
export function handshakeStatus(url: string, headers: Record<string, string>): Promise<number> {
  return new Promise((resolve) => {
    const ws = new WebSocket(url, { headers });
    ws.on('open', () => {
      ws.close();
      resolve(101);
    });
    ws.on('unexpected-response', (_req, res) => {
      resolve(res.statusCode ?? 0);
      ws.terminate();
    });
    ws.on('error', () => undefined);
  });
}

function sortKeys(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(sortKeys);
  if (v && typeof v === 'object') {
    return Object.fromEntries(
      Object.keys(v)
        .sort()
        .map((k) => [k, sortKeys((v as Record<string, unknown>)[k])]),
    );
  }
  return v;
}

/** Canonical JSON of a doc's content (Y.Map iteration order is replica-specific). */
export function canonical(doc: Y.Doc): string {
  return JSON.stringify(sortKeys({ columns: doc.getMap('columns').toJSON(), cards: doc.getMap('cards').toJSON(), shapes: doc.getMap('shapes').toJSON() }));
}
