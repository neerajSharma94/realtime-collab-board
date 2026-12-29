import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ApiClient, type TestServer, resetDatabase, startServer } from './helpers.js';

let srv: TestServer;

beforeAll(async () => {
  await resetDatabase();
  srv = await startServer();
});
afterAll(() => srv.close());

describe('auth', () => {
  it('registers, creates a personal workspace and a session cookie', async () => {
    const c = new ApiClient(srv.url);
    const res = await c.post<{ user: { email: string; handle: string } }>('/api/auth/register', {
      name: 'Nora North',
      email: 'Nora@Test.dev',
      password: 'correct horse',
    });
    expect(res.status).toBe(201);
    expect(res.body.user).toMatchObject({ email: 'nora@test.dev', handle: 'nora' });
    expect(c.cookie).toMatch(/^cl_session=/);
    const me = await c.get<{ user: { email: string } }>('/api/auth/me');
    expect(me.body.user.email).toBe('nora@test.dev');
    const ws = await c.get<{ workspaces: { name: string; role: string }[] }>('/api/workspaces');
    expect(ws.body.workspaces).toEqual([expect.objectContaining({ name: "Nora's workspace", role: 'owner' })]);
  });

  it('sets an httpOnly SameSite cookie and stores only a hash of the token', async () => {
    const res = await fetch(`${srv.url}/api/auth/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Cookie Check', email: 'cookie@test.dev', password: 'password123' }),
    });
    const header = res.headers.get('set-cookie') ?? '';
    expect(header).toMatch(/HttpOnly/i);
    expect(header).toMatch(/SameSite=Lax/i);
    const token = header.split(';')[0]!.split('=')[1]!;
    const { rows } = await srv.server.pool.query<{ id: string }>('select id from sessions');
    expect(rows.some((r) => r.id === token)).toBe(false);
  });

  it('gives a unique handle when names collide', async () => {
    const a = await new ApiClient(srv.url).register('Nora Second', 'nora2@test.dev');
    expect(a.user?.handle).toBe('nora2');
  });

  it('rejects duplicate emails, bad credentials and invalid input', async () => {
    const c = new ApiClient(srv.url);
    expect((await c.post('/api/auth/register', { name: 'X', email: 'nora@test.dev', password: 'password123' })).status).toBe(409);
    expect((await c.post('/api/auth/login', { email: 'nora@test.dev', password: 'wrong-password' })).status).toBe(401);
    expect((await c.post('/api/auth/login', { email: 'ghost@test.dev', password: 'whatever1' })).status).toBe(401);
    const bad = await c.post<{ message: string }>('/api/auth/register', { name: '', email: 'not-an-email', password: 'x' });
    expect(bad.status).toBe(400);
  });

  it('logs in and out', async () => {
    const c = new ApiClient(srv.url);
    expect((await c.post('/api/auth/login', { email: 'NORA@test.dev', password: 'correct horse' })).status).toBe(200);
    expect((await c.get('/api/auth/me')).status).toBe(200);
    await c.post('/api/auth/logout');
    const stale = new ApiClient(srv.url);
    stale.cookie = c.cookie;
    expect((await stale.get('/api/auth/me')).status).toBe(401);
  });

  it('requires a session for API routes', async () => {
    const c = new ApiClient(srv.url);
    expect((await c.get('/api/workspaces')).status).toBe(401);
    expect((await c.get('/api/notifications')).status).toBe(401);
  });

  it('blocks state-changing requests from foreign origins', async () => {
    const c = await new ApiClient(srv.url).register('Origin Test', 'origin@test.dev');
    const res = await c.request('POST', '/api/workspaces', { name: 'Evil' }, { origin: 'https://evil.example' });
    expect(res.status).toBe(403);
  });
});
