import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type TestServer, resetDatabase, setupBoard, startServer } from './helpers.js';

let srv: TestServer;
let s: Awaited<ReturnType<typeof setupBoard>>;

beforeAll(async () => {
  await resetDatabase();
  srv = await startServer();
  s = await setupBoard(srv.url);
});
afterAll(() => srv.close());

describe('REST role enforcement', () => {
  it('lets every member read the board, hides it from outsiders', async () => {
    for (const c of [s.owner, s.editor, s.viewer]) {
      expect((await c.get(`/api/boards/${s.boardId}`)).status).toBe(200);
    }
    expect((await s.outsider.get(`/api/boards/${s.boardId}`)).status).toBe(404);
    expect((await s.outsider.get(`/api/workspaces/${s.workspaceId}/boards`)).status).toBe(404);
  });

  it('reports the caller role on the board', async () => {
    const res = await s.viewer.get<{ board: { role: string } }>(`/api/boards/${s.boardId}`);
    expect(res.body.board.role).toBe('viewer');
  });

  it('only editors and owners can create boards and versions', async () => {
    expect((await s.viewer.post(`/api/workspaces/${s.workspaceId}/boards`, { name: 'Nope' })).status).toBe(403);
    expect((await s.editor.post(`/api/workspaces/${s.workspaceId}/boards`, { name: 'Yes', template: 'retro' })).status).toBe(201);
    expect((await s.viewer.post(`/api/boards/${s.boardId}/versions`, { name: 'v' })).status).toBe(403);
    expect((await s.editor.post(`/api/boards/${s.boardId}/versions`, { name: 'v' })).status).toBe(201);
  });

  it('only owners manage members and delete boards', async () => {
    const me = await s.outsider.get<{ user: { email: string } }>('/api/auth/me');
    expect((await s.editor.post(`/api/workspaces/${s.workspaceId}/members`, { email: me.body.user.email, role: 'viewer' })).status).toBe(403);
    expect((await s.editor.request('DELETE', `/api/boards/${s.boardId}`)).status).toBe(403);
    expect((await s.owner.post(`/api/workspaces/${s.workspaceId}/members`, { email: 'nobody@test.dev', role: 'viewer' })).status).toBe(404);
  });

  it('protects the last owner', async () => {
    const res = await s.owner.request('PATCH', `/api/workspaces/${s.workspaceId}/members/${s.owner.user!.id}`, { role: 'editor' });
    expect(res.status).toBe(409);
  });

  it('viewers cannot comment; editors can', async () => {
    expect((await s.viewer.post(`/api/boards/${s.boardId}/cards/whatever/comments`, { body: 'hi' })).status).toBe(403);
    expect((await s.editor.post(`/api/boards/${s.boardId}/cards/missing-card/comments`, { body: 'hi' })).status).toBe(404);
  });

  it('members can list members; viewers can leave a workspace', async () => {
    const members = await s.viewer.get<{ members: { role: string }[] }>(`/api/workspaces/${s.workspaceId}/members`);
    expect(members.body.members.map((m) => m.role)).toEqual(['owner', 'editor', 'viewer']);
    expect((await s.viewer.request('DELETE', `/api/workspaces/${s.workspaceId}/members/${s.viewer.user!.id}`)).status).toBe(200);
    expect((await s.viewer.get(`/api/boards/${s.boardId}`)).status).toBe(404);
  });
});
