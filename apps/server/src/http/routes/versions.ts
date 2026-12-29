import { SERVER_ORIGIN, type Version, colorForUser, createVersionInput, docFromUpdate, restoreDocContent } from '@corkloom/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { UUID_RE, notFound } from '../../services/access.js';
import { createVersion, getVersionState, listVersions } from '../../services/versions.js';
import { type AppContext, requireUser } from '../context.js';
import { requireBoardRole } from './boards.js';

const boardParams = z.object({ boardId: z.string().regex(UUID_RE) });
const versionParams = boardParams.extend({ versionId: z.string().regex(UUID_RE) });

export function versionRoutes(app: FastifyInstance, ctx: AppContext): void {
  app.get('/api/boards/:boardId/versions', async (req) => {
    const user = requireUser(req);
    const { boardId } = boardParams.parse(req.params);
    await requireBoardRole(ctx, boardId, user.id, 'viewer');
    const rows = await listVersions(ctx.pool, boardId);
    const versions: Version[] = rows.map((r) => ({
      id: r.id,
      boardId: r.board_id,
      name: r.name,
      kind: r.kind,
      stats: { cards: r.stats.cards ?? 0, columns: r.stats.columns ?? 0, shapes: r.stats.shapes ?? 0 },
      sizeBytes: Number(r.size_bytes),
      createdAt: r.created_at.toISOString(),
      createdBy: r.actor_id ? { id: r.actor_id, name: r.actor_name ?? '', color: colorForUser(r.actor_id) } : null,
    }));
    return { versions };
  });

  app.post('/api/boards/:boardId/versions', async (req, reply) => {
    const user = requireUser(req);
    const { boardId } = boardParams.parse(req.params);
    await requireBoardRole(ctx, boardId, user.id, 'editor');
    const { name } = createVersionInput.parse(req.body);
    const room = await ctx.rooms.acquire(boardId);
    if (!room) throw notFound('Board');
    try {
      const id = await createVersion(ctx.pool, boardId, room.doc, { name, kind: 'manual', userId: user.id });
      room.dirtySinceVersion = false;
      ctx.activity.record({ boardId, actorId: user.id, type: 'version.created', payload: { versionId: id, name } });
      return reply.code(201).send({ id });
    } finally {
      ctx.rooms.release(room);
    }
  });

  /** Binary Yjs state of a version, for client-side read-only preview. */
  app.get('/api/boards/:boardId/versions/:versionId/state', async (req, reply) => {
    const user = requireUser(req);
    const { boardId, versionId } = versionParams.parse(req.params);
    await requireBoardRole(ctx, boardId, user.id, 'viewer');
    const v = await getVersionState(ctx.pool, boardId, versionId);
    if (!v) throw notFound('Version');
    return reply.header('content-type', 'application/octet-stream').header('cache-control', 'private, max-age=31536000, immutable').send(Buffer.from(v.state));
  });

  /**
   * Restore a version. The current state is snapshotted first ("pre-restore")
   * so a restore can itself be undone, then the live document is transformed
   * into the old content with ordinary CRDT operations that every connected
   * (and offline) client merges.
   */
  app.post('/api/boards/:boardId/versions/:versionId/restore', async (req) => {
    const user = requireUser(req);
    const { boardId, versionId } = versionParams.parse(req.params);
    await requireBoardRole(ctx, boardId, user.id, 'editor');
    const v = await getVersionState(ctx.pool, boardId, versionId);
    if (!v) throw notFound('Version');
    const room = await ctx.rooms.acquire(boardId);
    if (!room) throw notFound('Board');
    try {
      await createVersion(ctx.pool, boardId, room.doc, { name: `Before restoring “${v.name}”`, kind: 'pre-restore', userId: user.id });
      const source = docFromUpdate(v.state);
      restoreDocContent(room.doc, source, SERVER_ORIGIN);
      source.destroy();
      await ctx.persistence.flush(boardId);
      ctx.activity.record({ boardId, actorId: user.id, type: 'version.restored', payload: { versionId, name: v.name } });
      return { ok: true };
    } finally {
      ctx.rooms.release(room);
    }
  });
}
