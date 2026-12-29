# Corkloom

**A multiplayer workspace where a kanban board and an infinite whiteboard share one conflict-free document.** Plan in columns, sketch on the canvas and see everyone's cursors live. Keep working offline and merge cleanly when you reconnect.

[![Live demo](https://img.shields.io/badge/live_demo-open_in_browser-E8622C)](https://neerajsharma94.github.io/realtime-collab-board/)
[![CI](https://github.com/neerajSharma94/realtime-collab-board/actions/workflows/ci.yml/badge.svg)](https://github.com/neerajSharma94/realtime-collab-board/actions/workflows/ci.yml)
[![Pages](https://github.com/neerajSharma94/realtime-collab-board/actions/workflows/pages.yml/badge.svg)](https://github.com/neerajSharma94/realtime-collab-board/actions/workflows/pages.yml)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6)
![License](https://img.shields.io/badge/license-MIT-green)

![Two people editing the same board: Leo drags a card while Ava adds one, then both draw on the whiteboard](docs/collab.gif)

<sub>Two separate browser sessions (Ava on the left, Leo on the right) editing one board. Recorded with Playwright from the seeded demo.</sub>

> **[Try the live demo →](https://neerajsharma94.github.io/realtime-collab-board/)** No sign-up and no server: it runs entirely in your browser with the sample workspace. Open it in two tabs to see real-time sync. [What the demo simulates](#live-demo)

---

## Contents

- [Live demo](#live-demo)
- [Features](#features)
- [Screenshots](#screenshots)
- [Architecture](#architecture)
- [Design decisions](#design-decisions)
- [Quick start](#quick-start)
- [Demo accounts](#demo-accounts)
- [Running two instances](#running-two-instances)
- [Testing](#testing)
- [Performance](#performance)
- [Project layout](#project-layout)

## Live demo

**[neerajsharma94.github.io/realtime-collab-board/](https://neerajsharma94.github.io/realtime-collab-board/)** is a static build of the same web app (`VITE_DEMO=1`), hosted on GitHub Pages. You're signed in as Ava, the workspace owner. Use the banner to switch to Leo, Mia or Sam (a read-only viewer), pause the simulated teammates, or reset the data.

**Open it in two tabs to see real-time sync.** Edits, cursors and presence move between tabs straight away, and the Work offline toggle shows local edits merging when you reconnect.

**What the demo simulates.** There is no backend, so some parts are real and some are stand-ins:

- **Real, the same code as the full app:** the React UI, the Yjs document model and every board operation (`packages/shared`), per-user undo, the `y-indexeddb` offline replica, the y-protocols sync and awareness messages, restore by CRDT diff, the activity feed derived from CRDT changes (the server's tracker, moved to `packages/shared`), templates, JSON/PNG export, the command palette and the mobile layout.
- **Mocked in the browser:**
  - The REST API is answered by a fetch adapter (`apps/web/src/demo`) with the server's routes, status codes and role checks, backed by `localStorage`.
  - Each board's "server copy" lives in IndexedDB.
  - Sync runs over `BroadcastChannel` instead of a WebSocket, so it only reaches tabs of the same browser.
  - Notifications use the same channel instead of Server-Sent Events.
  - Sign-in is a local demo session (no Argon2, no cookies).
- **Simulated teammates:** Leo and Mia are scripted bots. Each is a separate Yjs peer with its own document and awareness, so they move cursors, drag cards and add the odd sticky through the same sync path as a second tab, and your undo never touches their edits. One of them @mentions you once, so you can see a live notification.
- **Not exercised at all:** Postgres, Redis, the two-instance setup behind nginx, WebSocket upgrade auth, server-side dropping of viewer writes, and online counts. Autosave snapshots run every 3 minutes instead of 10. To see those parts, run the full stack ([Quick start](#quick-start)).

Your changes stay in this browser (IndexedDB and `localStorage`) until you choose **Reset demo data**.

## Features

**Real-time collaboration**
- Every board is one [Yjs](https://github.com/yjs/yjs) CRDT document, synced over WebSockets with the y-protocols handshake (state vectors + diffs).
- Live cursors, avatars, "Leo is here / Mia is moving" tags on cards, remote selection outlines on the canvas, and **follow mode**: click a teammate's avatar and your viewport tracks theirs, across both views.
- Per-user **undo/redo** (`Y.UndoManager` scoped to your own origin), so you never undo someone else's work.

**Kanban**
- Drag and drop between and within columns, **fully keyboard accessible** (Space to pick up, arrows to move, Space to drop) with screen-reader announcements.
- Card details: collaborative markdown description (a shared `Y.Text`), labels, assignees, due dates, checklists with progress, and comments.
- Concurrent moves can't duplicate a card. Its position is one atomic `{columnId, rank}` value ordered by fractional indexing.

**Whiteboard**
- Canvas 2D renderer with a uniform-grid spatial index for viewport culling and hit-testing.
- Pan and zoom, sticky notes, rectangles, ellipses, diamonds, freehand pen (perfect-freehand), text, and connectors that stay attached to shapes.
- Multi-select (marquee or shift-click), move, resize handles, z-order, duplicate, copy/paste and an eraser.
- Live **minimap** showing everyone's viewports, and PNG export.

**Offline-first**
- `y-indexeddb` keeps a full replica in the browser. The board opens and stays editable with no network.
- The status pill shows *Live*, *Connecting*, *Offline · edits saved locally* or *Syncing your edits*. A manual "Work offline" toggle is included.
- On reconnect, the sync handshake exchanges exactly the missing updates in both directions.

**Workspaces, roles and history**
- Email/password auth (Argon2id) with opaque httpOnly session cookies.
- Workspaces with **owner / editor / viewer** roles, enforced on every REST route *and* on the WebSocket. Viewers get a live read-only stream; the server drops any write they send.
- **Version snapshots**: manual, automatic (while people edit) and an automatic "Before restore" snapshot. Restores are applied as minimal CRDT operations, so they merge cleanly with people who are editing at that moment.
- Comments with `@mentions`, real-time notifications over Server-Sent Events, and an activity feed derived server-side from CRDT changes.

**Extras**
- ⌘K **command palette** (switch view, jump to boards, follow people, export, undo).
- **Board templates**: product sprint, retrospective, quarterly roadmap.
- **Export** to JSON (the full board) or PNG (the whiteboard).
- Responsive layout down to phone widths.

## Screenshots

| Kanban with live presence | Whiteboard with remote cursors and selections |
| --- | --- |
| ![Kanban](docs/kanban.png) | ![Whiteboard](docs/whiteboard.png) |
| **Card details, checklist and comments** | **Offline mode with local edits** |
| ![Card](docs/card.png) | ![Offline](docs/offline.png) |
| **Version history preview and restore** | **Activity feed** |
| ![History](docs/history.png) | ![Activity](docs/activity.png) |
| **Command palette** | **Sign in** |
| ![Command palette](docs/command-palette.png) | ![Login](docs/login.png) |

![Mobile layouts: home, kanban and whiteboard](docs/mobile.png)

## Architecture

```mermaid
flowchart LR
  subgraph Browser["Browser (each tab)"]
    UI["React 19 UI<br/>kanban + canvas"] --> DOC["Y.Doc"]
    DOC <--> IDB[("IndexedDB<br/>y-indexeddb")]
    DOC <--> WSP["y-websocket provider"]
    UI --> RQ["TanStack Query<br/>(REST + SSE)"]
  end

  WSP <-- "WS /ws/boards/:id<br/>sync + awareness" --> LB
  RQ <-- "HTTPS /api" --> LB
  LB["nginx<br/>round-robin, no sticky sessions"] --> S1 & S2

  subgraph S1["server-1 (Fastify + ws)"]
    R1["Room: Y.Doc + Awareness"]
  end
  subgraph S2["server-2 (Fastify + ws)"]
    R2["Room: Y.Doc + Awareness"]
  end

  R1 <-- "pub/sub rcb:room:{id}" --> REDIS[("Redis")]
  R2 <-- "pub/sub rcb:room:{id}" --> REDIS
  R1 -- "append merged updates" --> PG[("PostgreSQL<br/>board_updates · versions<br/>users · comments · activity")]
  R2 -- "append merged updates" --> PG
```

**Sync protocol.** The server speaks the standard y-protocols wire format (message 0 = sync, 1 = awareness, 3 = query awareness), so the stock `y-websocket` client works unchanged. On connect, the client sends SyncStep1 with its state vector. The server replies with SyncStep2 (what the client lacks) plus its own SyncStep1, and the client answers with what the server lacks. After that, both sides stream incremental updates.

```mermaid
sequenceDiagram
  participant A as Ava (server-1)
  participant S1 as server-1 room
  participant R as Redis
  participant S2 as server-2 room
  participant L as Leo (server-2)
  A->>S1: update (card moved)
  S1->>S1: apply to room doc, broadcast to local clients
  S1->>R: PUBLISH rcb:room:{id} {from: server-1, update}
  S1-->>S1: debounce, Y.mergeUpdates, INSERT board_updates
  R->>S2: message
  S2->>S2: apply (origin = Redis, not re-published, not re-persisted)
  S2->>L: update
```

**Persistence.** Each room appends *only its own clients'* updates to `board_updates`. Updates relayed from Redis were already persisted by the instance that produced them. Writes are debounced (150 ms) and merged into one row per flush. When a board's log passes 200 rows it is compacted into a single garbage-collected snapshot.

**Redis.** One subscriber connection per process, with channels multiplexed by reference count. When an instance loads a room it does a y-protocols handshake *with Redis as a peer*: it publishes SyncStep1 and any instance holding the room answers with the diff. That covers updates that are in another instance's memory but not yet flushed to Postgres. Presence counts live in a Redis hash with heartbeats, and notifications are pushed through a per-user channel so they reach whichever instance holds that user's SSE stream.

## Design decisions

**Why a CRDT (Yjs), not OT or last-write-wins rows.** Offline editing was a hard requirement. With OT, a central server has to transform every operation in order, which goes badly when a client returns after an hour offline with a pile of edits. A CRDT merges any two replicas deterministically with no coordinator. That makes IndexedDB a real replica (not a cache) and lets two server instances apply updates in any order. Yjs specifically has fast binary encoding, mature `Y.Text` for collaborative descriptions, `Y.UndoManager` for origin-scoped undo, and an awareness protocol for presence. The document model is designed to avoid CRDT foot-guns:
- A card's position is a single atomic value (`{columnId, rank}`). Two people moving the same card concurrently gives one winner, never a duplicate. That would not hold if the card lived in a per-column `Y.Array`.
- Ordering uses fractional-index keys with id tie-breaks, so concurrent inserts at the same spot are stable on every replica.
- Labels and assignees are maps used as sets, so concurrent toggles commute.
- Cards whose column was deleted concurrently fall back to the first column instead of vanishing.

**Auth on the WebSocket upgrade, not after connect.** The session cookie is checked during the HTTP `Upgrade` request, before any socket exists:
- Unknown session: `401`.
- Board you can't see: `404`, so the board's existence isn't leaked.
- Disallowed `Origin`: `403`. This blocks cross-site WebSocket hijacking, since cookies are sent on cross-origin upgrades.

Access is enforced in a few other places too:
- Viewers are admitted but their sync *updates* are dropped server-side. They can still send awareness, so others see them.
- Awareness messages are validated, so a client can't claim to be another user.
- A role change or removal is broadcast on Redis. Every instance closes affected sockets with code `4003` and the client reconnects with its new role. A deleted board closes sockets with `4004`.

Sessions are random 256-bit tokens. The database stores only their SHA-256, so a leaked table can't be replayed.

**Snapshotting and compaction.** Storage is an append-only log of merged Yjs updates. Writes stay cheap: no read-modify-write and no lock on the hot path. When the log passes a threshold, one instance takes `pg_advisory_xact_lock(hashtext('compact:' || boardId))`, folds every row up to a max id into one GC'd state update, and deletes the folded rows. Yjs updates are idempotent and commutative, so rows appended concurrently by another instance (id above the max) stay valid. Nothing can be lost even with no coordination beyond the lock. Version snapshots are separate full-state blobs:
- Auto snapshots are taken at most every 10 minutes per board while people edit. A Redis `SET NX` lock ensures only one instance takes them, and the newest 50 are kept.
- Restoring computes a diff between the current doc and the snapshot (`restoreDocContent`) and applies it as normal CRDT operations, which every client merges live. Replacing the document would have broken anyone with offline edits.

**Activity can't be forged.** The feed is derived on the server from `observeDeep` events whose transaction origin is an authenticated connection. Clients never send "activity" messages, so the actor shown is always the real one. Rapid edits by one person to one card are coalesced into a single entry.

**Custom sync server over a framework.** Hocuspocus would work, but writing the room, persistence and Redis layers directly (about 900 lines in `apps/server/src/sync`) made the multi-instance behaviour explicit and testable: echo suppression, own-update-only persistence and the Redis handshake.

## Quick start

**Everything in Docker** (Postgres, Redis, two API/sync instances, nginx):

```bash
docker compose up --build
# open http://localhost:3300 (the demo workspace is seeded automatically)
docker compose down        # add -v to wipe the database
```

**Local development** (Node 22+):

```bash
npm install
cp .env.example .env
npm run db:up              # Postgres on :5435, Redis on :6381
npm run seed               # demo workspace (also runs on server start with SEED_DEMO=true)
npm run dev                # API/sync on :8300, Vite on :3300
```

| Service | Port |
| --- | --- |
| Web (Vite or nginx) | 3300 |
| API + sync, instance 1 / 2 | 8300 / 8301 |
| PostgreSQL | 5435 |
| Redis | 6381 |

## Demo accounts

All demo accounts use the password **`corkloom-demo`**. The data is fictional.

| Account | Role in "Lumen Atlas" |
| --- | --- |
| `ava@example.com` (Ava Lindqvist) | Owner |
| `leo@example.com` (Leo Okafor) | Editor |
| `mia@example.com` (Mia Tanaka) | Editor |
| `sam@example.com` (Sam Rivera) | Viewer (read-only) |

Open two browsers, or one normal and one private window, and sign in as different people to see presence and live merging.

## Running two instances

`docker compose up` starts `server-1` (:8300) and `server-2` (:8301) behind nginx. nginx round-robins **without sticky sessions** on purpose, so two people on the same board usually land on different instances:

```bash
for i in 1 2 3 4; do curl -s localhost:3300/api/health; echo; done
# {"status":"ok","instance":"server-2","rooms":0}
# {"status":"ok","instance":"server-1","rooms":0}
# ...
```

Each instance keeps its own in-memory room (a `Y.Doc` plus awareness) for the boards its clients have open:
- Document updates and awareness (cursors, selections) published to `rcb:room:{boardId}` are applied by every other instance holding that room. Echoes are suppressed by instance id.
- Persistence happens only on the instance that received the update.
- When the last client leaves, the room is flushed and unloaded after 30 s.
- If an instance dies, its clients reconnect through nginx to the survivor and resync from Postgres plus any peer that is still live.

The integration suite runs this exact topology in-process (`apps/server/test/scale.test.ts`): two servers share Postgres and Redis, and a client on each must converge.

## Testing

| Suite | What it covers | Count |
| --- | --- | --- |
| **Unit** (`packages/shared`, Vitest) | fractional indexing, kanban and whiteboard doc operations, concurrent-move convergence, restore-by-diff, per-user undo, geometry and hit-testing, mentions | 42 |
| **Integration** (`apps/server`, Vitest against real Postgres + Redis) | auth and sessions, WS upgrade auth (401/403/404, bad Origin), viewer writes dropped, awareness spoofing rejected, role change kicks sockets, persistence round-trip across restart, compaction, two clients converging, **two server instances** sharing a room through Redis, SSE notifications, activity coalescing, version restore | 33 |
| **End-to-end** (Playwright, Chromium) | login; **two browser contexts** concurrently editing kanban (inserts, rename, keyboard drag), card details (checklist + simultaneous typing in one description) and whiteboard shapes; **offline → online merge** with concurrent edits on both sides, then a reload from the server; viewer read-only enforcement including a doctored client | 9 |
| **Demo smoke** (Playwright against `vite preview` of the static demo build) | boots signed in under the Pages base path, deep-link reload, two tabs syncing over BroadcastChannel, offline merge, version restore, comments and activity, the simulated teammates, viewer read-only mode, reset; fails on any console error | 7 |

```bash
npm run lint && npm run typecheck
npm run test:unit
npm run db:up && npm run test:integration   # uses database corkloom_test and Redis db 1
npx playwright install chromium && npm run test:e2e
npm run test:demo                            # static demo build, no database needed
```

CI (GitHub Actions) runs lint, typecheck, unit, integration (Postgres and Redis service containers), build, Playwright e2e, the demo smoke test and a Docker job. A separate Pages workflow builds the demo, smoke-tests it and deploys it. The Docker job builds both images, boots the two-instance stack and smoke-tests through nginx.

## Performance

Measured on an Apple M5 laptop (16 GB, macOS 26.6) in Chrome 159 against a local production build (single server instance, Postgres and Redis in Docker). Draw time is the canvas render pass as reported by the app (`data-frame-ms`), sampled over about 60 frames while panning. These are local numbers, not a benchmark suite.

| Shapes on board | Insert in one transaction | Visible to 2nd client | Draw at 100 % zoom (≈90 visible) | Draw at 10 % zoom (all in view, up to 4,350 drawn) |
| ---: | ---: | ---: | ---: | ---: |
| 1,000 | 20 ms | 119 ms | 0.2 ms median | 0.7 ms median / 0.9 ms p95 |
| 5,000 | 65 ms | 337 ms | 0.7 ms median | 2.8 ms median / 2.9 ms p95 |
| 10,000 | 122 ms | 645 ms | 0.8 ms median / 1.0 ms p95 | 3.1 ms median / 3.3 ms p95 |

The spatial index keeps draw time almost flat as the board grows when zoomed in: from 5k to 10k shapes it went from 0.7 to 0.8 ms. "Visible to 2nd client" is the time from the start of the transaction until a second browser context has the shapes in its store.

## Project layout

```
apps/
  server/            Fastify REST + ws sync server
    src/sync/        rooms, y-protocols handling, Redis bus, Postgres persistence
    src/http/        auth, workspaces, boards, comments, versions, notifications (SSE)
    test/            integration tests (real Postgres + Redis, two-instance test)
  web/               React 19 + Vite client
    src/lib/collab/  BoardSession (Y.Doc + IndexedDB + WebSocket + UndoManager), hooks
    src/demo/        static demo only: in-browser API, BroadcastChannel sync, scripted teammates
    src/features/    kanban, whiteboard (canvas renderer, spatial index), presence, history...
packages/
  shared/            doc schema + operations, fractional indexing, geometry, zod schemas, demo seed data
e2e/                 Playwright specs (multi-context collaboration, offline merge)
docker-compose.yml   Postgres, Redis, server-1, server-2, nginx
```

**Stack:**
- TypeScript (strict) throughout.
- Front end: React 19, Vite 8, TanStack Query, Radix UI, Tailwind CSS 4, dnd-kit, cmdk.
- Sync and storage: Yjs, y-protocols, y-indexeddb.
- Back end: Fastify 5, ws, PostgreSQL 17, Redis 7 (ioredis), zod 4, Argon2id.
- Testing: Vitest, Playwright.

## License

[MIT](LICENSE) © 2026 Neeraj Sharma
