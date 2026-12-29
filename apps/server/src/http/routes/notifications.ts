import type { StreamEvent } from '@corkloom/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { UUID_RE } from '../../services/access.js';
import { userChannel } from '../../sync/bus.js';
import { type AppContext, requireUser } from '../context.js';

export function notificationRoutes(app: FastifyInstance, ctx: AppContext): void {
  app.get('/api/notifications', async (req) => ctx.notifier.list(requireUser(req).id));

  app.post('/api/notifications/read-all', async (req) => {
    const user = requireUser(req);
    await ctx.pool.query('update notifications set read_at = now() where user_id = $1 and read_at is null', [user.id]);
    return { ok: true };
  });

  app.post('/api/notifications/:id/read', async (req) => {
    const user = requireUser(req);
    const { id } = z.object({ id: z.string().regex(UUID_RE) }).parse(req.params);
    await ctx.pool.query('update notifications set read_at = coalesce(read_at, now()) where id = $1 and user_id = $2', [id, user.id]);
    return { ok: true };
  });

  /**
   * Server-sent events for per-user pushes (notifications). Works across
   * instances: publishers write to the user's Redis channel and whichever
   * instance holds this stream forwards the event.
   */
  app.get('/api/stream', async (req, reply) => {
    const user = requireUser(req);
    reply.hijack();
    const res = reply.raw;
    res.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
    });
    const send = (event: StreamEvent) => res.write(`data: ${JSON.stringify(event)}\n\n`);
    res.write('retry: 3000\n\n');
    const unsubscribe = await ctx.bus.subscribe(userChannel(user.id), (payload) => {
      res.write(`data: ${new TextDecoder().decode(payload)}\n\n`);
    });
    const ping = setInterval(() => send({ type: 'ping' }), 25_000);
    req.raw.on('close', () => {
      clearInterval(ping);
      void unsubscribe();
    });
  });
}
