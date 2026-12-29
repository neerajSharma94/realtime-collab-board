import cookie from '@fastify/cookie';
import rateLimit from '@fastify/rate-limit';
import Fastify, { type FastifyInstance, LogController } from 'fastify';
import { ZodError } from 'zod';
import { SESSION_COOKIE, getSessionUser } from './auth/sessions.js';
import type { Config } from './config.js';
import { type Pool, createPool, migrate } from './db/pool.js';
import type { AppContext } from './http/context.js';
import { authRoutes } from './http/routes/auth.js';
import { boardRoutes } from './http/routes/boards.js';
import { commentRoutes } from './http/routes/comments.js';
import { notificationRoutes } from './http/routes/notifications.js';
import { versionRoutes } from './http/routes/versions.js';
import { workspaceRoutes } from './http/routes/workspaces.js';
import { HttpError } from './services/access.js';
import { ActivityRecorder } from './services/activity.js';
import { Notifier } from './services/notifications.js';
import { PresenceTracker } from './services/presence.js';
import { createVersion } from './services/versions.js';
import { seedDemo } from './seed.js';
import { RedisBus } from './sync/bus.js';
import { Persistence } from './sync/persistence.js';
import { RoomManager } from './sync/rooms.js';
import { attachWebSocketServer } from './sync/ws.js';

const AUTHZ_CHANNEL = 'rcb:authz';
const UNSAFE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export interface CorkloomServer {
  app: FastifyInstance;
  ctx: AppContext;
  pool: Pool;
  listen: () => Promise<string>;
  close: () => Promise<void>;
}

export async function createServer(config: Config, opts: { pool?: Pool; logger?: boolean } = {}): Promise<CorkloomServer> {
  const app = Fastify({
    logger:
      opts.logger === false
        ? false
        : {
            level: config.LOG_LEVEL,
            base: { instance: config.INSTANCE_ID },
            ...(config.NODE_ENV === 'development' ? { transport: { target: 'pino-pretty', options: { singleLine: true } } } : {}),
          },
    trustProxy: true,
    // Health checks run every few seconds per instance; keep them out of the logs.
    logController: new LogController({ disableRequestLogging: (req) => req.url === '/api/health' }),
    bodyLimit: 1024 * 1024,
  });
  const log = app.log;
  const pool = opts.pool ?? createPool(config.DATABASE_URL);
  await migrate(pool, log);

  const bus = new RedisBus(config.REDIS_URL, config.INSTANCE_ID);
  const persistence = new Persistence(pool, { debounceMs: config.PERSIST_DEBOUNCE_MS, compactThreshold: config.COMPACT_THRESHOLD, log });
  const activity = new ActivityRecorder(pool, log);
  const presence = new PresenceTracker(bus.pub, config.INSTANCE_ID);
  const notifier = new Notifier(pool, bus);

  const rooms: RoomManager = new RoomManager(
    pool,
    {
      instanceId: config.INSTANCE_ID,
      bus,
      persistence,
      activity,
      presence,
      log,
      autoVersionMs: config.AUTO_VERSION_MINUTES * 60_000,
      onAutoVersion: async (room) => {
        // Only one instance snapshots a shared room per interval.
        const lock = await bus.pub.set(`rcb:autoversion:${room.boardId}`, config.INSTANCE_ID, 'PX', config.AUTO_VERSION_MINUTES * 60_000 - 1000, 'NX');
        room.dirtySinceVersion = false;
        if (lock !== 'OK') return;
        const name = `Autosave ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC`;
        await createVersion(pool, room.boardId, room.doc, { name, kind: 'auto', userId: null }).catch((err: unknown) =>
          log.warn({ err }, 'auto version failed'),
        );
      },
    },
    config.ROOM_IDLE_MS,
    log,
  );

  const unsubscribeAuthz = await bus.subscribe(AUTHZ_CHANNEL, (payload) => {
    const msg = JSON.parse(new TextDecoder().decode(payload)) as {
      filter: { boardId?: string; workspaceId?: string; userId?: string };
      code: number;
      reason: string;
    };
    rooms.disconnect(msg.filter, msg.code, msg.reason);
  });

  const ctx: AppContext = {
    config,
    pool,
    bus,
    rooms,
    persistence,
    activity,
    presence,
    notifier,
    log,
    revoke: async (filter, code, reason) => {
      await bus.publishJson(AUTHZ_CHANNEL, { filter, code, reason });
    },
  };

  await app.register(cookie);
  await app.register(rateLimit, { global: false, redis: bus.pub, nameSpace: 'rcb:ratelimit:' });

  app.decorateRequest('user', null);
  app.addHook('onRequest', async (req) => {
    // CSRF defence in depth (cookies are also SameSite=Lax): state-changing
    // requests from a browser must come from an allowed origin.
    if (UNSAFE_METHODS.has(req.method)) {
      const origin = req.headers.origin;
      if (origin && !config.allowedOrigins.includes(origin)) throw new HttpError(403, 'bad_origin', 'Cross-origin request blocked');
    }
    req.user = await getSessionUser(pool, req.cookies[SESSION_COOKIE]);
  });

  app.setErrorHandler((err, req, reply) => {
    if (err instanceof ZodError) {
      const first = err.issues[0];
      return reply.code(400).send({ error: 'invalid_request', message: first ? `${first.path.join('.') || 'body'}: ${first.message}` : 'Invalid request' });
    }
    if (err instanceof HttpError) return reply.code(err.statusCode).send({ error: err.code, message: err.message });
    const e = err as { statusCode?: number; message?: string; code?: string };
    if (e.statusCode && e.statusCode < 500) {
      return reply.code(e.statusCode).send({ error: e.code ?? 'bad_request', message: e.message ?? 'Bad request' });
    }
    req.log.error({ err }, 'unhandled error');
    return reply.code(500).send({ error: 'internal', message: 'Something went wrong' });
  });

  app.get('/api/health', async () => {
    await pool.query('select 1');
    return { status: 'ok', instance: config.INSTANCE_ID, rooms: rooms.size };
  });

  authRoutes(app, ctx);
  workspaceRoutes(app, ctx);
  boardRoutes(app, ctx);
  commentRoutes(app, ctx);
  versionRoutes(app, ctx);
  notificationRoutes(app, ctx);

  if (config.SEED_DEMO) {
    await seedDemo(pool, persistence, log);
  }

  const wsServer = attachWebSocketServer(app.server, { pool, rooms, allowedOrigins: config.allowedOrigins, log });

  let closed = false;
  return {
    app,
    ctx,
    pool,
    listen: () => app.listen({ host: config.HOST, port: config.PORT }),
    close: async () => {
      if (closed) return;
      closed = true;
      wsServer.close();
      await rooms.closeAll();
      await persistence.flushAll();
      await activity.flushAll();
      await presence.close();
      await unsubscribeAuthz();
      await app.close();
      await bus.close();
      if (!opts.pool) await pool.end();
    },
  };
}
