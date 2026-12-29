import { randomBytes } from 'node:crypto';
import { z } from 'zod';

const bool = z
  .enum(['true', 'false', '1', '0', ''])
  .transform((v) => v === 'true' || v === '1');

const envSchema = z.object({
  NODE_ENV: z.string().default('development'),
  HOST: z.string().default('0.0.0.0'),
  PORT: z.coerce.number().int().default(8300),
  DATABASE_URL: z.string().default('postgres://corkloom:corkloom@localhost:5435/corkloom'),
  REDIS_URL: z.string().default('redis://localhost:6381'),
  /** Unique per process; used to drop our own messages from Redis fan-out. */
  INSTANCE_ID: z.string().default(() => `node-${randomBytes(3).toString('hex')}`),
  /** Comma-separated list of origins allowed to call the API / open sockets. */
  ALLOWED_ORIGINS: z.string().default('http://localhost:3300'),
  COOKIE_SECURE: bool.default(false),
  SEED_DEMO: bool.default(false),
  LOG_LEVEL: z.string().default('info'),
  /** Compact a board's update log once it has this many rows. */
  COMPACT_THRESHOLD: z.coerce.number().int().positive().default(200),
  /** Minutes between automatic version snapshots of an actively edited board. */
  AUTO_VERSION_MINUTES: z.coerce.number().positive().default(10),
  /** How long an idle room stays in memory after the last client leaves. */
  ROOM_IDLE_MS: z.coerce.number().int().nonnegative().default(30_000),
  /** Debounce window for batching document updates into Postgres. */
  PERSIST_DEBOUNCE_MS: z.coerce.number().int().nonnegative().default(150),
  RATE_LIMIT_AUTH: z.coerce.number().int().positive().default(20),
});

export type Config = z.infer<typeof envSchema> & { allowedOrigins: string[] };

export function loadConfig(overrides: Partial<Record<keyof z.infer<typeof envSchema>, string>> = {}): Config {
  const parsed = envSchema.parse({ ...process.env, ...overrides });
  return {
    ...parsed,
    allowedOrigins: parsed.ALLOWED_ORIGINS.split(',')
      .map((o) => o.trim())
      .filter(Boolean),
  };
}
