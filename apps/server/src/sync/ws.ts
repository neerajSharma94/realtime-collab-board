import type { IncomingMessage, Server } from 'node:http';
import type { Duplex } from 'node:stream';
import type { FastifyBaseLogger } from 'fastify';
import { WebSocketServer } from 'ws';
import { SESSION_COOKIE, getSessionUser, parseCookies } from '../auth/sessions.js';
import type { Pool } from '../db/pool.js';
import { UUID_RE, getBoardAccess } from '../services/access.js';
import { Connection } from './room.js';
import type { RoomManager } from './rooms.js';

const PATH_RE = /^\/ws\/boards\/([^/?#]+)$/;
const HEARTBEAT_MS = 30_000;

function reject(socket: Duplex, status: number, message: string): void {
  socket.end(`HTTP/1.1 ${status} ${message}\r\nConnection: close\r\nContent-Type: text/plain\r\nContent-Length: ${Buffer.byteLength(message)}\r\n\r\n${message}`);
}

/**
 * Authenticated WebSocket endpoint: `/ws/boards/:boardId`.
 *
 * Authorisation happens on the HTTP upgrade request, before a socket exists:
 * the session cookie is resolved to a user, the Origin header is checked
 * (browsers attach cookies to cross-site WebSocket handshakes, so this blocks
 * cross-site WebSocket hijacking) and the user's workspace role decides
 * whether the connection is read-write or read-only.
 */
export function attachWebSocketServer(
  server: Server,
  deps: { pool: Pool; rooms: RoomManager; allowedOrigins: string[]; log: FastifyBaseLogger },
): { wss: WebSocketServer; close: () => void } {
  const { pool, rooms, allowedOrigins, log } = deps;
  const wss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 * 1024 });
  const live = new Set<Connection>();

  const onUpgrade = async (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    socket.on('error', () => socket.destroy());
    try {
      const url = new URL(req.url ?? '/', 'http://localhost');
      const match = PATH_RE.exec(url.pathname);
      if (!match) return reject(socket, 404, 'Not Found');
      const boardId = decodeURIComponent(match[1]!);
      if (!UUID_RE.test(boardId)) return reject(socket, 404, 'Not Found');

      const origin = req.headers.origin;
      if (origin && !allowedOrigins.includes(origin)) return reject(socket, 403, 'Forbidden');

      const user = await getSessionUser(pool, parseCookies(req.headers.cookie)[SESSION_COOKIE]);
      if (!user) return reject(socket, 401, 'Unauthorized');

      const access = await getBoardAccess(pool, boardId, user.id);
      if (!access) return reject(socket, 404, 'Not Found');
      if (!access.role) return reject(socket, 403, 'Forbidden');
      const role = access.role;

      wss.handleUpgrade(req, socket, head, (ws) => {
        const conn = new Connection(ws, user, role);
        live.add(conn);
        // Buffer messages that arrive while the room is loading.
        const queue: Uint8Array[] = [];
        let room: Awaited<ReturnType<RoomManager['get']>> = null;
        let closed = false;

        ws.on('message', (data: Buffer, isBinary: boolean) => {
          if (!isBinary) return;
          const msg = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
          if (!room) {
            queue.push(msg);
            return;
          }
          try {
            room.handleMessage(conn, msg);
          } catch (err) {
            log.warn({ err, boardId }, 'malformed sync message');
            ws.close(1003, 'malformed message');
          }
        });
        ws.on('pong', () => {
          conn.isAlive = true;
        });
        ws.on('close', () => {
          closed = true;
          live.delete(conn);
          if (room) {
            room.removeConnection(conn);
            rooms.maybeUnload(room);
          }
        });
        ws.on('error', () => ws.terminate());

        rooms
          .get(boardId)
          .then((r) => {
            if (!r) return ws.close(4404, 'board not found');
            if (closed) return rooms.maybeUnload(r);
            room = r;
            r.addConnection(conn);
            for (const m of queue.splice(0)) r.handleMessage(conn, m);
          })
          .catch((err: unknown) => {
            log.error({ err, boardId }, 'failed to load room');
            ws.close(1011, 'failed to load board');
          });
      });
    } catch (err) {
      log.error({ err }, 'upgrade failed');
      reject(socket, 500, 'Internal Server Error');
    }
  };

  const listener = (req: IncomingMessage, socket: Duplex, head: Buffer) => void onUpgrade(req, socket, head);
  server.on('upgrade', listener);

  // Drop sockets that stop answering pings (laptop lid closed, network gone).
  const heartbeat = setInterval(() => {
    for (const conn of live) {
      if (!conn.isAlive) {
        conn.ws.terminate();
        continue;
      }
      conn.isAlive = false;
      conn.ws.ping();
    }
  }, HEARTBEAT_MS);
  heartbeat.unref();

  return {
    wss,
    close: () => {
      clearInterval(heartbeat);
      server.off('upgrade', listener);
      for (const ws of wss.clients) ws.terminate();
      wss.close();
    },
  };
}
