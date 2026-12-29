import {
  type Activity,
  type Board,
  type Role,
  SERVER_ORIGIN,
  applyTemplate,
  canEdit,
  canManage,
  colorForUser,
  createBoardInput,
  updateBoardInput,
} from '@corkloom/shared';
import type { FastifyInstance } from 'fastify';
import * as Y from 'yjs';
import { z } from 'zod';
import { withTx } from '../../db/pool.js';
import { type BoardAccess, UUID_RE, forbidden, getBoardAccess, notFound } from '../../services/access.js';
import { type AppContext, requireUser } from '../context.js';
import { listMembers, requireWorkspaceRole } from './workspaces.js';

const wsParams = z.object({ workspaceId: z.string().regex(UUID_RE) });
const boardParams = z.object({ boardId: z.string().regex(UUID_RE) });

interface BoardRow {
  id: string;
  workspace_id: string;
  workspace_name: string;
  name: string;
  description: string;
  template: string;
  role: Role;
  created_at: Date;
  updated_at: Date;
}

const toBoard = (r: BoardRow, online = 0): Board => ({
  id: r.id,
  workspaceId: r.workspace_id,
  workspaceName: r.workspace_name,
  name: r.name,
  description: r.description,
  template: r.template,
  role: r.role,
  createdAt: r.created_at.toISOString(),
  updatedAt: r.updated_at.toISOString(),
  onlineCount: online,
});

/** Resolve board access for the current user, enforcing a minimum role. */
export async function requireBoardRole(ctx: AppContext, boardId: string, userId: string, required: Role): Promise<BoardAccess & { role: Role }> {
  const access = await getBoardAccess(ctx.pool, boardId, userId);
  if (!access || !access.role) throw notFound('Board');
  const ok = required === 'viewer' || (required === 'editor' ? canEdit(access.role) : canManage(access.role));
  if (!ok) throw forbidden(required === 'editor' ? 'Viewers have read-only access to this board' : 'Only workspace owners can do that');
  return access as BoardAccess & { role: Role };
}

const BOARD_SELECT = `
  select b.id, b.workspace_id, w.name as workspace_name, b.name, b.description, b.template, m.role, b.created_at, b.updated_at
    from boards b
    join workspaces w on w.id = b.workspace_id
    join workspace_members m on m.workspace_id = b.workspace_id and m.user_id = $1`;

export function boardRoutes(app: FastifyInstance, ctx: AppContext): void {
  app.get('/api/boards', async (req) => {
    const user = requireUser(req);
    const { rows } = await ctx.pool.query<BoardRow>(`${BOARD_SELECT} order by b.updated_at desc limit 50`, [user.id]);
    const online = await ctx.presence.onlineCounts(rows.map((r) => r.id));
    return { boards: rows.map((r) => toBoard(r, online.get(r.id))) };
  });

  app.get('/api/workspaces/:workspaceId/boards', async (req) => {
    const user = requireUser(req);
    const { workspaceId } = wsParams.parse(req.params);
    await requireWorkspaceRole(ctx, workspaceId, user.id, 'viewer');
    const { rows } = await ctx.pool.query<BoardRow>(`${BOARD_SELECT} where b.workspace_id = $2 order by b.updated_at desc`, [user.id, workspaceId]);
    const online = await ctx.presence.onlineCounts(rows.map((r) => r.id));
    return { boards: rows.map((r) => toBoard(r, online.get(r.id))) };
  });

  app.post('/api/workspaces/:workspaceId/boards', async (req, reply) => {
    const user = requireUser(req);
    const { workspaceId } = wsParams.parse(req.params);
    await requireWorkspaceRole(ctx, workspaceId, user.id, 'editor');
    const input = createBoardInput.parse(req.body);
    const doc = new Y.Doc();
    applyTemplate(doc, input.template, { createdBy: user.id, origin: SERVER_ORIGIN });
    const id = await withTx(ctx.pool, async (db) => {
      const { rows } = await db.query<{ id: string }>(
        'insert into boards (workspace_id, name, description, template, created_by) values ($1, $2, $3, $4, $5) returning id',
        [workspaceId, input.name, input.description ?? '', input.template, user.id],
      );
      const boardId = rows[0]!.id;
      await ctx.persistence.storeInitial(boardId, Y.encodeStateAsUpdate(doc), db);
      await db.query("insert into activity (board_id, actor_id, type, payload) values ($1, $2, 'board.created', $3)", [
        boardId,
        user.id,
        JSON.stringify({ name: input.name, template: input.template }),
      ]);
      return boardId;
    });
    doc.destroy();
    const { rows } = await ctx.pool.query<BoardRow>(`${BOARD_SELECT} where b.id = $2`, [user.id, id]);
    return reply.code(201).send({ board: toBoard(rows[0]!) });
  });

  app.get('/api/boards/:boardId', async (req) => {
    const user = requireUser(req);
    const { boardId } = boardParams.parse(req.params);
    const { rows } = await ctx.pool.query<BoardRow>(`${BOARD_SELECT} where b.id = $2`, [user.id, boardId]);
    if (!rows[0]) throw notFound('Board');
    const online = await ctx.presence.onlineCounts([boardId]);
    return { board: toBoard(rows[0], online.get(boardId)) };
  });

  app.patch('/api/boards/:boardId', async (req) => {
    const user = requireUser(req);
    const { boardId } = boardParams.parse(req.params);
    await requireBoardRole(ctx, boardId, user.id, 'editor');
    const input = updateBoardInput.parse(req.body);
    await ctx.pool.query(
      'update boards set name = coalesce($2, name), description = coalesce($3, description), updated_at = now() where id = $1',
      [boardId, input.name ?? null, input.description ?? null],
    );
    const { rows } = await ctx.pool.query<BoardRow>(`${BOARD_SELECT} where b.id = $2`, [user.id, boardId]);
    return { board: toBoard(rows[0]!) };
  });

  app.delete('/api/boards/:boardId', async (req) => {
    const user = requireUser(req);
    const { boardId } = boardParams.parse(req.params);
    await requireBoardRole(ctx, boardId, user.id, 'owner');
    await ctx.revoke({ boardId }, 4004, 'board deleted');
    await ctx.persistence.flush(boardId);
    await ctx.pool.query('delete from boards where id = $1', [boardId]);
    return { ok: true };
  });

  app.get('/api/boards/:boardId/members', async (req) => {
    const user = requireUser(req);
    const { boardId } = boardParams.parse(req.params);
    const access = await requireBoardRole(ctx, boardId, user.id, 'viewer');
    return { members: await listMembers(ctx, access.workspaceId) };
  });

  app.get('/api/boards/:boardId/activity', async (req) => {
    const user = requireUser(req);
    const { boardId } = boardParams.parse(req.params);
    const { before } = z.object({ before: z.coerce.number().int().positive().optional() }).parse(req.query);
    await requireBoardRole(ctx, boardId, user.id, 'viewer');
    const { rows } = await ctx.pool.query<{
      id: string;
      type: Activity['type'];
      payload: Record<string, unknown>;
      created_at: Date;
      actor_id: string | null;
      actor_name: string | null;
    }>(
      `select a.id, a.type, a.payload, a.created_at, u.id as actor_id, u.name as actor_name
         from activity a left join users u on u.id = a.actor_id
        where a.board_id = $1 and ($2::bigint is null or a.id < $2)
        order by a.id desc limit 40`,
      [boardId, before ?? null],
    );
    const items: Activity[] = rows.map((r) => ({
      id: r.id,
      boardId,
      type: r.type,
      payload: r.payload,
      createdAt: r.created_at.toISOString(),
      actor: { id: r.actor_id ?? '', name: r.actor_name ?? 'Someone', color: colorForUser(r.actor_id ?? '') },
    }));
    return { items, nextCursor: rows.length === 40 ? Number(rows[rows.length - 1]!.id) : null };
  });
}
