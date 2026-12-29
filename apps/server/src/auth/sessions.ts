import { createHash, randomBytes } from 'node:crypto';
import { type User, colorForUser } from '@corkloom/shared';
import type { Queryable } from '../db/pool.js';

export const SESSION_COOKIE = 'cl_session';
export const SESSION_TTL_DAYS = 30;

const sha256 = (token: string) => createHash('sha256').update(token).digest('hex');

export interface UserRow {
  id: string;
  email: string;
  name: string;
  handle: string;
}

export function toUser(row: UserRow): User {
  return { id: row.id, email: row.email, name: row.name, handle: row.handle, color: colorForUser(row.id) };
}

/** Create a session and return the raw token (only ever stored client-side, in an httpOnly cookie). */
export async function createSession(db: Queryable, userId: string): Promise<{ token: string; expiresAt: Date }> {
  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + SESSION_TTL_DAYS * 86_400_000);
  await db.query('insert into sessions (id, user_id, expires_at) values ($1, $2, $3)', [sha256(token), userId, expiresAt]);
  return { token, expiresAt };
}

export async function getSessionUser(db: Queryable, token: string | undefined): Promise<User | null> {
  if (!token || token.length > 128) return null;
  const { rows } = await db.query<UserRow>(
    `select u.id, u.email, u.name, u.handle
       from sessions s join users u on u.id = s.user_id
      where s.id = $1 and s.expires_at > now()`,
    [sha256(token)],
  );
  return rows[0] ? toUser(rows[0]) : null;
}

export async function deleteSession(db: Queryable, token: string | undefined): Promise<void> {
  if (!token) return;
  await db.query('delete from sessions where id = $1', [sha256(token)]);
}

/** Minimal cookie header parser (used on WebSocket upgrade requests). */
export function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx < 0) continue;
    const key = part.slice(0, idx).trim();
    const value = part.slice(idx + 1).trim();
    if (key) {
      try {
        out[key] = decodeURIComponent(value);
      } catch {
        out[key] = value;
      }
    }
  }
  return out;
}
