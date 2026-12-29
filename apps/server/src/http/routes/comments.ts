import { type Comment, SERVER_ORIGIN, colorForUser, createCommentInput, getCard, parseMentions, setCommentCount } from '@corkloom/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { HttpError, UUID_RE, forbidden, notFound } from '../../services/access.js';
import { type AppContext, requireUser } from '../context.js';
import { requireBoardRole } from './boards.js';

const cardParams = z.object({ boardId: z.string().regex(UUID_RE), cardId: z.string().min(1).max(64) });
const commentParams = z.object({ boardId: z.string().regex(UUID_RE), commentId: z.string().regex(UUID_RE) });

interface CommentRow {
  id: string;
  board_id: string;
  card_id: string;
  body: string;
  mentions: string[];
  created_at: Date;
  author_id: string | null;
  author_name: string | null;
}

const toComment = (r: CommentRow): Comment => ({
  id: r.id,
  boardId: r.board_id,
  cardId: r.card_id,
  body: r.body,
  mentions: r.mentions,
  createdAt: r.created_at.toISOString(),
  author: { id: r.author_id ?? '', name: r.author_name ?? 'Deleted user', color: colorForUser(r.author_id ?? '') },
});

const SELECT = `
  select c.id, c.board_id, c.card_id, c.body, c.mentions, c.created_at, u.id as author_id, u.name as author_name
    from comments c left join users u on u.id = c.author_id`;

/** Write the authoritative comment count into the live document (server-origin CRDT edit). */
async function syncCommentCount(ctx: AppContext, boardId: string, cardId: string) {
  const { rows } = await ctx.pool.query<{ count: string }>('select count(*) from comments where board_id = $1 and card_id = $2', [boardId, cardId]);
  const room = await ctx.rooms.acquire(boardId);
  if (!room) return;
  try {
    setCommentCount(room.doc, cardId, Number(rows[0]?.count ?? 0), SERVER_ORIGIN);
  } finally {
    ctx.rooms.release(room);
  }
}

export function commentRoutes(app: FastifyInstance, ctx: AppContext): void {
  app.get('/api/boards/:boardId/cards/:cardId/comments', async (req) => {
    const user = requireUser(req);
    const { boardId, cardId } = cardParams.parse(req.params);
    await requireBoardRole(ctx, boardId, user.id, 'viewer');
    const { rows } = await ctx.pool.query<CommentRow>(`${SELECT} where c.board_id = $1 and c.card_id = $2 order by c.created_at`, [boardId, cardId]);
    return { comments: rows.map(toComment) };
  });

  app.post('/api/boards/:boardId/cards/:cardId/comments', async (req, reply) => {
    const user = requireUser(req);
    const { boardId, cardId } = cardParams.parse(req.params);
    const access = await requireBoardRole(ctx, boardId, user.id, 'editor');
    const { body } = createCommentInput.parse(req.body);

    const room = await ctx.rooms.acquire(boardId);
    if (!room) throw notFound('Board');
    let card;
    try {
      card = getCard(room.doc, cardId);
    } finally {
      ctx.rooms.release(room);
    }
    if (!card) throw new HttpError(404, 'not_found', 'Card not found');

    // Resolve @handles against workspace members only.
    const handles = parseMentions(body);
    const mentioned = handles.length
      ? (
          await ctx.pool.query<{ id: string; handle: string }>(
            `select u.id, u.handle from users u join workspace_members m on m.user_id = u.id
              where m.workspace_id = $1 and u.handle = any($2)`,
            [access.workspaceId, handles],
          )
        ).rows
      : [];

    const { rows } = await ctx.pool.query<{ id: string }>(
      'insert into comments (board_id, card_id, author_id, body, mentions) values ($1, $2, $3, $4, $5) returning id',
      [boardId, cardId, user.id, body, mentioned.map((m) => m.handle)],
    );
    const created = await ctx.pool.query<CommentRow>(`${SELECT} where c.id = $1`, [rows[0]!.id]);
    const comment = toComment(created.rows[0]!);

    await syncCommentCount(ctx, boardId, cardId);
    const preview = `on “${card.title}”: ${body}`;
    const mentionedIds = mentioned.map((m) => m.id);
    await ctx.notifier.notify({ userIds: mentionedIds, type: 'mention', actorId: user.id, boardId, cardId, preview });
    // Assignees hear about new comments on their cards too.
    const assignees = card.assignees.filter((id) => !mentionedIds.includes(id));
    if (assignees.length) {
      const members = await ctx.pool.query<{ user_id: string }>('select user_id from workspace_members where workspace_id = $1 and user_id = any($2)', [
        access.workspaceId,
        assignees,
      ]);
      await ctx.notifier.notify({ userIds: members.rows.map((r) => r.user_id), type: 'comment', actorId: user.id, boardId, cardId, preview });
    }
    ctx.activity.record({ boardId, actorId: user.id, type: 'comment.created', payload: { cardId, title: card.title, preview: body.slice(0, 120) } });
    return reply.code(201).send({ comment });
  });

  app.delete('/api/boards/:boardId/comments/:commentId', async (req) => {
    const user = requireUser(req);
    const { boardId, commentId } = commentParams.parse(req.params);
    const access = await requireBoardRole(ctx, boardId, user.id, 'viewer');
    const { rows } = await ctx.pool.query<{ author_id: string | null; card_id: string }>(
      'select author_id, card_id from comments where id = $1 and board_id = $2',
      [commentId, boardId],
    );
    const row = rows[0];
    if (!row) throw notFound('Comment');
    if (row.author_id !== user.id && access.role !== 'owner') throw forbidden('You can only delete your own comments');
    await ctx.pool.query('delete from comments where id = $1', [commentId]);
    await syncCommentCount(ctx, boardId, row.card_id);
    return { ok: true };
  });
}
