import { handleFromName, loginInput, registerInput } from '@corkloom/shared';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { DUMMY_HASH, hashPassword, verifyPassword } from '../../auth/password.js';
import { SESSION_COOKIE, type UserRow, createSession, deleteSession, toUser } from '../../auth/sessions.js';
import { type Queryable, withTx } from '../../db/pool.js';
import { HttpError } from '../../services/access.js';
import { type AppContext, requireUser } from '../context.js';

export async function uniqueHandle(db: Queryable, name: string): Promise<string> {
  const base = handleFromName(name);
  const { rows } = await db.query<{ handle: string }>("select handle from users where handle = $1 or handle like $1 || '%'", [base]);
  const taken = new Set(rows.map((r) => r.handle));
  if (!taken.has(base)) return base;
  for (let i = 2; ; i++) if (!taken.has(`${base}${i}`)) return `${base}${i}`;
}

export function authRoutes(app: FastifyInstance, ctx: AppContext): void {
  const setCookie = (reply: FastifyReply, token: string, expires: Date) =>
    reply.setCookie(SESSION_COOKIE, token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: ctx.config.COOKIE_SECURE,
      path: '/',
      expires,
    });

  const authLimit = { rateLimit: { max: ctx.config.RATE_LIMIT_AUTH, timeWindow: '1 minute' } };

  app.post('/api/auth/register', { config: authLimit }, async (req, reply) => {
    const input = registerInput.parse(req.body);
    const passwordHash = await hashPassword(input.password);
    const user = await withTx(ctx.pool, async (db) => {
      const exists = await db.query('select 1 from users where email = $1', [input.email]);
      if (exists.rowCount) throw new HttpError(409, 'email_taken', 'An account with that email already exists');
      const handle = await uniqueHandle(db, input.name);
      const { rows } = await db.query<UserRow>(
        'insert into users (email, name, handle, password_hash) values ($1, $2, $3, $4) returning id, email, name, handle',
        [input.email, input.name, handle, passwordHash],
      );
      const u = rows[0]!;
      const ws = await db.query<{ id: string }>('insert into workspaces (name, created_by) values ($1, $2) returning id', [
        `${input.name.split(' ')[0]}'s workspace`,
        u.id,
      ]);
      await db.query("insert into workspace_members (workspace_id, user_id, role) values ($1, $2, 'owner')", [ws.rows[0]!.id, u.id]);
      return u;
    });
    const session = await createSession(ctx.pool, user.id);
    setCookie(reply, session.token, session.expiresAt);
    return reply.code(201).send({ user: toUser(user) });
  });

  app.post('/api/auth/login', { config: authLimit }, async (req, reply) => {
    const input = loginInput.parse(req.body);
    const { rows } = await ctx.pool.query<UserRow & { password_hash: string }>(
      'select id, email, name, handle, password_hash from users where email = $1',
      [input.email],
    );
    const row = rows[0];
    // Always run a verification so response time doesn't reveal whether the email exists.
    const ok = await verifyPassword(row?.password_hash ?? DUMMY_HASH, input.password);
    if (!row || !ok) throw new HttpError(401, 'invalid_credentials', 'Email or password is incorrect');
    const session = await createSession(ctx.pool, row.id);
    setCookie(reply, session.token, session.expiresAt);
    return { user: toUser(row) };
  });

  app.post('/api/auth/logout', async (req, reply) => {
    await deleteSession(ctx.pool, req.cookies[SESSION_COOKIE]);
    reply.clearCookie(SESSION_COOKIE, { path: '/' });
    return { ok: true };
  });

  app.get('/api/auth/me', async (req) => ({ user: requireUser(req) }));
}
