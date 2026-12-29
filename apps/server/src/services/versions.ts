import { type Version, boardStats } from '@corkloom/shared';
import * as Y from 'yjs';
import type { Queryable } from '../db/pool.js';

const MAX_AUTO_VERSIONS = 50;

export interface VersionRow {
  id: string;
  board_id: string;
  name: string;
  kind: Version['kind'];
  stats: { cards: number; columns: number; shapes: number };
  size_bytes: number;
  created_at: Date;
  actor_id: string | null;
  actor_name: string | null;
}

export async function createVersion(
  db: Queryable,
  boardId: string,
  doc: Y.Doc,
  opts: { name: string; kind: Version['kind']; userId: string | null },
): Promise<string> {
  const state = Y.encodeStateAsUpdate(doc);
  const s = boardStats(doc);
  const { rows } = await db.query<{ id: string }>(
    `insert into board_versions (board_id, name, kind, state, stats, created_by)
     values ($1, $2, $3, $4, $5, $6) returning id`,
    [boardId, opts.name, opts.kind, Buffer.from(state), JSON.stringify({ cards: s.cards, columns: s.columns, shapes: s.shapes }), opts.userId],
  );
  if (opts.kind === 'auto') {
    await db.query(
      `delete from board_versions where id in (
         select id from board_versions where board_id = $1 and kind = 'auto'
         order by created_at desc offset $2)`,
      [boardId, MAX_AUTO_VERSIONS],
    );
  }
  return rows[0]!.id;
}

export async function listVersions(db: Queryable, boardId: string): Promise<VersionRow[]> {
  const { rows } = await db.query<VersionRow>(
    `select v.id, v.board_id, v.name, v.kind, v.stats, octet_length(v.state) as size_bytes, v.created_at,
            u.id as actor_id, u.name as actor_name
       from board_versions v left join users u on u.id = v.created_by
      where v.board_id = $1
      order by v.created_at desc
      limit 100`,
    [boardId],
  );
  return rows;
}

export async function getVersionState(db: Queryable, boardId: string, versionId: string): Promise<{ name: string; state: Uint8Array } | null> {
  const { rows } = await db.query<{ name: string; state: Buffer }>('select name, state from board_versions where id = $1 and board_id = $2', [
    versionId,
    boardId,
  ]);
  const r = rows[0];
  return r ? { name: r.name, state: new Uint8Array(r.state.buffer, r.state.byteOffset, r.state.byteLength) } : null;
}
