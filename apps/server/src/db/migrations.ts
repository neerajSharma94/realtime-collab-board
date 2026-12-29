/**
 * Ordered SQL migrations. Embedded as strings so the bundled server has no
 * runtime file lookups. Applied under a Postgres advisory lock so several
 * instances starting at once don't race.
 */
export const MIGRATIONS: { version: number; name: string; sql: string }[] = [
  {
    version: 1,
    name: 'initial schema',
    sql: `
      create table users (
        id uuid primary key default gen_random_uuid(),
        email text not null unique,
        name text not null,
        handle text not null unique,
        password_hash text not null,
        created_at timestamptz not null default now()
      );

      create table sessions (
        id text primary key,              -- sha256(token); the raw token only lives in the cookie
        user_id uuid not null references users(id) on delete cascade,
        created_at timestamptz not null default now(),
        expires_at timestamptz not null
      );
      create index sessions_user_idx on sessions(user_id);

      create table workspaces (
        id uuid primary key default gen_random_uuid(),
        name text not null,
        created_by uuid references users(id) on delete set null,
        created_at timestamptz not null default now()
      );

      create table workspace_members (
        workspace_id uuid not null references workspaces(id) on delete cascade,
        user_id uuid not null references users(id) on delete cascade,
        role text not null check (role in ('owner', 'editor', 'viewer')),
        created_at timestamptz not null default now(),
        primary key (workspace_id, user_id)
      );
      create index workspace_members_user_idx on workspace_members(user_id);

      create table boards (
        id uuid primary key default gen_random_uuid(),
        workspace_id uuid not null references workspaces(id) on delete cascade,
        name text not null,
        description text not null default '',
        template text not null default 'blank',
        created_by uuid references users(id) on delete set null,
        created_at timestamptz not null default now(),
        updated_at timestamptz not null default now()
      );
      create index boards_workspace_idx on boards(workspace_id);

      -- Append-only Yjs update log, periodically compacted into one row.
      create table board_updates (
        id bigserial primary key,
        board_id uuid not null references boards(id) on delete cascade,
        data bytea not null,
        created_at timestamptz not null default now()
      );
      create index board_updates_board_idx on board_updates(board_id, id);

      create table board_versions (
        id uuid primary key default gen_random_uuid(),
        board_id uuid not null references boards(id) on delete cascade,
        name text not null,
        kind text not null check (kind in ('manual', 'auto', 'pre-restore')),
        state bytea not null,
        stats jsonb not null default '{}',
        created_by uuid references users(id) on delete set null,
        created_at timestamptz not null default now()
      );
      create index board_versions_board_idx on board_versions(board_id, created_at desc);

      create table comments (
        id uuid primary key default gen_random_uuid(),
        board_id uuid not null references boards(id) on delete cascade,
        card_id text not null,
        author_id uuid references users(id) on delete set null,
        body text not null,
        mentions text[] not null default '{}',
        created_at timestamptz not null default now()
      );
      create index comments_card_idx on comments(board_id, card_id, created_at);

      create table notifications (
        id uuid primary key default gen_random_uuid(),
        user_id uuid not null references users(id) on delete cascade,
        type text not null,
        board_id uuid references boards(id) on delete cascade,
        card_id text,
        actor_id uuid references users(id) on delete set null,
        preview text not null default '',
        read_at timestamptz,
        created_at timestamptz not null default now()
      );
      create index notifications_user_idx on notifications(user_id, created_at desc);

      create table activity (
        id bigserial primary key,
        board_id uuid not null references boards(id) on delete cascade,
        actor_id uuid references users(id) on delete set null,
        type text not null,
        payload jsonb not null default '{}',
        created_at timestamptz not null default now()
      );
      create index activity_board_idx on activity(board_id, id desc);
    `,
  },
];
