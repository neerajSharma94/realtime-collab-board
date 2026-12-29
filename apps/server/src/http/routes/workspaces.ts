import {
  type Member,
  type Role,
  type Workspace,
  addMemberInput,
  canManage,
  colorForUser,
  createWorkspaceInput,
  updateMemberInput,
} from '@corkloom/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { withTx } from '../../db/pool.js';
import { HttpError, UUID_RE, forbidden, getWorkspaceRole, notFound } from '../../services/access.js';
import { type AppContext, requireUser } from '../context.js';

const params = z.object({ workspaceId: z.string().regex(UUID_RE) });
const memberParams = params.extend({ userId: z.string().regex(UUID_RE) });

export async function requireWorkspaceRole(ctx: AppContext, workspaceId: string, userId: string, required: Role): Promise<Role> {
  const role = await getWorkspaceRole(ctx.pool, workspaceId, userId);
  if (!role) throw notFound('Workspace');
  const rank = { viewer: 0, editor: 1, owner: 2 } as const;
  if (rank[role] < rank[required]) throw forbidden();
  return role;
}

export function workspaceRoutes(app: FastifyInstance, ctx: AppContext): void {
  app.get('/api/workspaces', async (req) => {
    const user = requireUser(req);
    const { rows } = await ctx.pool.query<{ id: string; name: string; role: Role; created_at: Date; member_count: string; board_count: string }>(
      `select w.id, w.name, m.role, w.created_at,
              (select count(*) from workspace_members x where x.workspace_id = w.id) as member_count,
              (select count(*) from boards b where b.workspace_id = w.id) as board_count
         from workspaces w join workspace_members m on m.workspace_id = w.id and m.user_id = $1
        order by w.created_at`,
      [user.id],
    );
    const workspaces: Workspace[] = rows.map((r) => ({
      id: r.id,
      name: r.name,
      role: r.role,
      memberCount: Number(r.member_count),
      boardCount: Number(r.board_count),
      createdAt: r.created_at.toISOString(),
    }));
    return { workspaces };
  });

  app.post('/api/workspaces', async (req, reply) => {
    const user = requireUser(req);
    const input = createWorkspaceInput.parse(req.body);
    const id = await withTx(ctx.pool, async (db) => {
      const { rows } = await db.query<{ id: string }>('insert into workspaces (name, created_by) values ($1, $2) returning id', [input.name, user.id]);
      await db.query("insert into workspace_members (workspace_id, user_id, role) values ($1, $2, 'owner')", [rows[0]!.id, user.id]);
      return rows[0]!.id;
    });
    return reply.code(201).send({ workspace: { id, name: input.name, role: 'owner', memberCount: 1, boardCount: 0, createdAt: new Date().toISOString() } });
  });

  app.get('/api/workspaces/:workspaceId/members', async (req) => {
    const user = requireUser(req);
    const { workspaceId } = params.parse(req.params);
    await requireWorkspaceRole(ctx, workspaceId, user.id, 'viewer');
    return { members: await listMembers(ctx, workspaceId) };
  });

  app.post('/api/workspaces/:workspaceId/members', async (req, reply) => {
    const user = requireUser(req);
    const { workspaceId } = params.parse(req.params);
    await requireWorkspaceRole(ctx, workspaceId, user.id, 'owner');
    const input = addMemberInput.parse(req.body);
    const { rows } = await ctx.pool.query<{ id: string }>('select id from users where email = $1', [input.email]);
    const target = rows[0];
    if (!target) throw new HttpError(404, 'user_not_found', 'No Corkloom account uses that email yet');
    const res = await ctx.pool.query(
      'insert into workspace_members (workspace_id, user_id, role) values ($1, $2, $3) on conflict do nothing',
      [workspaceId, target.id, input.role],
    );
    if (!res.rowCount) throw new HttpError(409, 'already_member', 'That person is already a member');
    const ws = await ctx.pool.query<{ name: string }>('select name from workspaces where id = $1', [workspaceId]);
    await ctx.notifier.notify({
      userIds: [target.id],
      type: 'member_added',
      actorId: user.id,
      preview: `added you to ${ws.rows[0]?.name ?? 'a workspace'} as ${input.role}`,
    });
    return reply.code(201).send({ members: await listMembers(ctx, workspaceId) });
  });

  app.patch('/api/workspaces/:workspaceId/members/:userId', async (req) => {
    const user = requireUser(req);
    const { workspaceId, userId } = memberParams.parse(req.params);
    await requireWorkspaceRole(ctx, workspaceId, user.id, 'owner');
    const { role } = updateMemberInput.parse(req.body);
    await withTx(ctx.pool, async (db) => {
      const res = await db.query('update workspace_members set role = $3 where workspace_id = $1 and user_id = $2', [workspaceId, userId, role]);
      if (!res.rowCount) throw notFound('Member');
      await assertHasOwner(db, workspaceId);
    });
    // Live sockets were authorised with the old role: make them reconnect.
    await ctx.revoke({ workspaceId, userId }, 4003, 'role changed');
    return { members: await listMembers(ctx, workspaceId) };
  });

  app.delete('/api/workspaces/:workspaceId/members/:userId', async (req) => {
    const user = requireUser(req);
    const { workspaceId, userId } = memberParams.parse(req.params);
    const role = await requireWorkspaceRole(ctx, workspaceId, user.id, 'viewer');
    if (userId !== user.id && !canManage(role)) throw forbidden();
    await withTx(ctx.pool, async (db) => {
      const res = await db.query('delete from workspace_members where workspace_id = $1 and user_id = $2', [workspaceId, userId]);
      if (!res.rowCount) throw notFound('Member');
      await assertHasOwner(db, workspaceId);
    });
    await ctx.revoke({ workspaceId, userId }, 4003, 'removed from workspace');
    return { ok: true };
  });
}

async function assertHasOwner(db: { query: AppContext['pool']['query'] }, workspaceId: string) {
  const { rows } = await db.query<{ count: string }>("select count(*) from workspace_members where workspace_id = $1 and role = 'owner'", [workspaceId]);
  if (Number(rows[0]?.count ?? 0) === 0) throw new HttpError(409, 'last_owner', 'A workspace needs at least one owner');
}

export async function listMembers(ctx: AppContext, workspaceId: string): Promise<Member[]> {
  const { rows } = await ctx.pool.query<{ id: string; name: string; email: string; handle: string; role: Role }>(
    `select u.id, u.name, u.email, u.handle, m.role
       from workspace_members m join users u on u.id = m.user_id
      where m.workspace_id = $1
      order by case m.role when 'owner' then 0 when 'editor' then 1 else 2 end, u.name`,
    [workspaceId],
  );
  return rows.map((r) => ({ userId: r.id, name: r.name, email: r.email, handle: r.handle, role: r.role, color: colorForUser(r.id) }));
}
