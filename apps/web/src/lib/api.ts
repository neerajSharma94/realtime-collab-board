import type {
  Activity,
  Board,
  Comment,
  CreateBoardInput,
  LoginInput,
  Member,
  Notification,
  RegisterInput,
  Role,
  User,
  Version,
  Workspace,
} from '@corkloom/shared';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      credentials: 'same-origin',
      headers: body !== undefined ? { 'content-type': 'application/json' } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, 'network', 'You appear to be offline');
  }
  if (!res.ok) {
    let code = 'error';
    let message = res.statusText || 'Request failed';
    try {
      const data = (await res.json()) as { error?: string; message?: string };
      code = data.error ?? code;
      message = data.message ?? message;
    } catch {
      /* not json */
    }
    throw new ApiError(res.status, code, message);
  }
  if (res.headers.get('content-type')?.includes('application/octet-stream')) {
    return new Uint8Array(await res.arrayBuffer()) as T;
  }
  return (await res.json()) as T;
}

export const api = {
  me: () => request<{ user: User }>('GET', '/api/auth/me'),
  login: (input: LoginInput) => request<{ user: User }>('POST', '/api/auth/login', input),
  register: (input: RegisterInput) => request<{ user: User }>('POST', '/api/auth/register', input),
  logout: () => request<{ ok: true }>('POST', '/api/auth/logout'),

  workspaces: () => request<{ workspaces: Workspace[] }>('GET', '/api/workspaces'),
  createWorkspace: (name: string) => request<{ workspace: Workspace }>('POST', '/api/workspaces', { name }),
  members: (workspaceId: string) => request<{ members: Member[] }>('GET', `/api/workspaces/${workspaceId}/members`),
  addMember: (workspaceId: string, email: string, role: Role) =>
    request<{ members: Member[] }>('POST', `/api/workspaces/${workspaceId}/members`, { email, role }),
  updateMember: (workspaceId: string, userId: string, role: Role) =>
    request<{ members: Member[] }>('PATCH', `/api/workspaces/${workspaceId}/members/${userId}`, { role }),
  removeMember: (workspaceId: string, userId: string) => request<{ ok: true }>('DELETE', `/api/workspaces/${workspaceId}/members/${userId}`),

  allBoards: () => request<{ boards: Board[] }>('GET', '/api/boards'),
  boards: (workspaceId: string) => request<{ boards: Board[] }>('GET', `/api/workspaces/${workspaceId}/boards`),
  createBoard: (workspaceId: string, input: CreateBoardInput) => request<{ board: Board }>('POST', `/api/workspaces/${workspaceId}/boards`, input),
  board: (boardId: string) => request<{ board: Board }>('GET', `/api/boards/${boardId}`),
  updateBoard: (boardId: string, input: { name?: string; description?: string }) => request<{ board: Board }>('PATCH', `/api/boards/${boardId}`, input),
  deleteBoard: (boardId: string) => request<{ ok: true }>('DELETE', `/api/boards/${boardId}`),
  boardMembers: (boardId: string) => request<{ members: Member[] }>('GET', `/api/boards/${boardId}/members`),
  activity: (boardId: string) => request<{ items: Activity[]; nextCursor: number | null }>('GET', `/api/boards/${boardId}/activity`),

  comments: (boardId: string, cardId: string) => request<{ comments: Comment[] }>('GET', `/api/boards/${boardId}/cards/${cardId}/comments`),
  addComment: (boardId: string, cardId: string, body: string) =>
    request<{ comment: Comment }>('POST', `/api/boards/${boardId}/cards/${cardId}/comments`, { body }),
  deleteComment: (boardId: string, commentId: string) => request<{ ok: true }>('DELETE', `/api/boards/${boardId}/comments/${commentId}`),

  versions: (boardId: string) => request<{ versions: Version[] }>('GET', `/api/boards/${boardId}/versions`),
  createVersion: (boardId: string, name: string) => request<{ id: string }>('POST', `/api/boards/${boardId}/versions`, { name }),
  versionState: (boardId: string, versionId: string) => request<Uint8Array>('GET', `/api/boards/${boardId}/versions/${versionId}/state`),
  restoreVersion: (boardId: string, versionId: string) => request<{ ok: true }>('POST', `/api/boards/${boardId}/versions/${versionId}/restore`),

  notifications: () => request<{ items: Notification[]; unread: number }>('GET', '/api/notifications'),
  readAllNotifications: () => request<{ ok: true }>('POST', '/api/notifications/read-all'),
  readNotification: (id: string) => request<{ ok: true }>('POST', `/api/notifications/${id}/read`),
};

export const qk = {
  me: ['me'] as const,
  workspaces: ['workspaces'] as const,
  allBoards: ['boards'] as const,
  boards: (workspaceId: string) => ['workspaces', workspaceId, 'boards'] as const,
  members: (workspaceId: string) => ['workspaces', workspaceId, 'members'] as const,
  board: (boardId: string) => ['board', boardId] as const,
  boardMembers: (boardId: string) => ['board', boardId, 'members'] as const,
  activity: (boardId: string) => ['board', boardId, 'activity'] as const,
  versions: (boardId: string) => ['board', boardId, 'versions'] as const,
  comments: (boardId: string, cardId: string) => ['board', boardId, 'comments', cardId] as const,
  notifications: ['notifications'] as const,
};
