import type { Role } from '@corkloom/shared';
import type { Queryable } from '../db/pool.js';

export class HttpError extends Error {
  constructor(
    readonly statusCode: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export const notFound = (what = 'Resource') => new HttpError(404, 'not_found', `${what} not found`);
export const forbidden = (message = 'You do not have permission to do that') => new HttpError(403, 'forbidden', message);

export async function getWorkspaceRole(db: Queryable, workspaceId: string, userId: string): Promise<Role | null> {
  const { rows } = await db.query<{ role: Role }>('select role from workspace_members where workspace_id = $1 and user_id = $2', [
    workspaceId,
    userId,
  ]);
  return rows[0]?.role ?? null;
}

export interface BoardAccess {
  boardId: string;
  workspaceId: string;
  workspaceName: string;
  name: string;
  role: Role | null;
}

/** Board metadata plus the caller's role (null if not a member). Null if the board doesn't exist. */
export async function getBoardAccess(db: Queryable, boardId: string, userId: string): Promise<BoardAccess | null> {
  const { rows } = await db.query<{ id: string; workspace_id: string; workspace_name: string; name: string; role: Role | null }>(
    `select b.id, b.workspace_id, w.name as workspace_name, b.name, m.role
       from boards b
       join workspaces w on w.id = b.workspace_id
       left join workspace_members m on m.workspace_id = b.workspace_id and m.user_id = $2
      where b.id = $1`,
    [boardId, userId],
  );
  const r = rows[0];
  if (!r) return null;
  return { boardId: r.id, workspaceId: r.workspace_id, workspaceName: r.workspace_name, name: r.name, role: r.role };
}

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
