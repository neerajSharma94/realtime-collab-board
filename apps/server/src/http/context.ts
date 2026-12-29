import type { User } from '@corkloom/shared';
import type { FastifyBaseLogger, FastifyReply, FastifyRequest } from 'fastify';
import type { Config } from '../config.js';
import type { Pool } from '../db/pool.js';
import type { ActivityRecorder } from '../services/activity.js';
import { HttpError } from '../services/access.js';
import type { Notifier } from '../services/notifications.js';
import type { PresenceTracker } from '../services/presence.js';
import type { RedisBus } from '../sync/bus.js';
import type { Persistence } from '../sync/persistence.js';
import type { RoomManager } from '../sync/rooms.js';

export interface AppContext {
  config: Config;
  pool: Pool;
  bus: RedisBus;
  rooms: RoomManager;
  persistence: Persistence;
  activity: ActivityRecorder;
  presence: PresenceTracker;
  notifier: Notifier;
  log: FastifyBaseLogger;
  /** Ask every instance to drop matching sockets so they re-authorise. */
  revoke: (filter: { boardId?: string; workspaceId?: string; userId?: string }, code: number, reason: string) => Promise<void>;
}

declare module 'fastify' {
  interface FastifyRequest {
    user: User | null;
  }
}

export function requireUser(req: FastifyRequest): User {
  if (!req.user) throw new HttpError(401, 'unauthorized', 'Sign in to continue');
  return req.user;
}

export type Handler = (req: FastifyRequest, reply: FastifyReply) => Promise<unknown>;
