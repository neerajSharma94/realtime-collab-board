import { z } from 'zod';
import { ROLES } from './roles.js';
import { TEMPLATE_IDS } from './doc/templates.js';

export const roleSchema = z.enum(ROLES);

export const registerInput = z.object({
  name: z.string().trim().min(1, 'Name is required').max(60),
  email: z.email('Enter a valid email').max(254).transform((e) => e.toLowerCase()),
  password: z.string().min(8, 'Use at least 8 characters').max(200),
});
export type RegisterInput = z.input<typeof registerInput>;

export const loginInput = z.object({
  email: z.email('Enter a valid email').transform((e) => e.toLowerCase()),
  password: z.string().min(1, 'Password is required').max(200),
});
export type LoginInput = z.input<typeof loginInput>;

export const userSchema = z.object({
  id: z.string(),
  name: z.string(),
  email: z.string(),
  handle: z.string(),
  color: z.string(),
});
export type User = z.infer<typeof userSchema>;

export const createWorkspaceInput = z.object({ name: z.string().trim().min(1).max(80) });

export const workspaceSchema = z.object({
  id: z.string(),
  name: z.string(),
  role: roleSchema,
  memberCount: z.number(),
  boardCount: z.number(),
  createdAt: z.string(),
});
export type Workspace = z.infer<typeof workspaceSchema>;

export const memberSchema = z.object({
  userId: z.string(),
  name: z.string(),
  email: z.string(),
  handle: z.string(),
  color: z.string(),
  role: roleSchema,
});
export type Member = z.infer<typeof memberSchema>;

export const addMemberInput = z.object({
  email: z.email().transform((e) => e.toLowerCase()),
  role: roleSchema,
});
export const updateMemberInput = z.object({ role: roleSchema });

export const templateIdSchema = z.enum(TEMPLATE_IDS);

export const createBoardInput = z.object({
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().max(280).optional(),
  template: templateIdSchema.default('blank'),
});
export type CreateBoardInput = z.input<typeof createBoardInput>;

export const updateBoardInput = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  description: z.string().trim().max(280).optional(),
});

export const boardSchema = z.object({
  id: z.string(),
  workspaceId: z.string(),
  workspaceName: z.string(),
  name: z.string(),
  description: z.string(),
  template: z.string(),
  role: roleSchema,
  createdAt: z.string(),
  updatedAt: z.string(),
  onlineCount: z.number(),
});
export type Board = z.infer<typeof boardSchema>;

export const actorSchema = z.object({ id: z.string(), name: z.string(), color: z.string() });
export type Actor = z.infer<typeof actorSchema>;

export const createCommentInput = z.object({ body: z.string().trim().min(1).max(4000) });

export const commentSchema = z.object({
  id: z.string(),
  boardId: z.string(),
  cardId: z.string(),
  author: actorSchema,
  body: z.string(),
  mentions: z.array(z.string()),
  createdAt: z.string(),
});
export type Comment = z.infer<typeof commentSchema>;

export const NOTIFICATION_TYPES = ['mention', 'comment', 'member_added'] as const;
export const notificationSchema = z.object({
  id: z.string(),
  type: z.enum(NOTIFICATION_TYPES),
  boardId: z.string().nullable(),
  boardName: z.string().nullable(),
  cardId: z.string().nullable(),
  actor: actorSchema,
  preview: z.string(),
  read: z.boolean(),
  createdAt: z.string(),
});
export type Notification = z.infer<typeof notificationSchema>;

export const ACTIVITY_TYPES = [
  'board.created',
  'card.created',
  'card.moved',
  'card.renamed',
  'card.deleted',
  'column.created',
  'column.deleted',
  'comment.created',
  'version.created',
  'version.restored',
  'member.added',
] as const;
export type ActivityType = (typeof ACTIVITY_TYPES)[number];

export const activitySchema = z.object({
  id: z.string(),
  boardId: z.string(),
  actor: actorSchema,
  type: z.enum(ACTIVITY_TYPES),
  payload: z.record(z.string(), z.unknown()),
  createdAt: z.string(),
});
export type Activity = z.infer<typeof activitySchema>;

export const VERSION_KINDS = ['manual', 'auto', 'pre-restore'] as const;
export const createVersionInput = z.object({ name: z.string().trim().min(1).max(80) });
export const versionSchema = z.object({
  id: z.string(),
  boardId: z.string(),
  name: z.string(),
  kind: z.enum(VERSION_KINDS),
  createdBy: actorSchema.nullable(),
  createdAt: z.string(),
  stats: z.object({ cards: z.number(), columns: z.number(), shapes: z.number() }),
  sizeBytes: z.number(),
});
export type Version = z.infer<typeof versionSchema>;

/** Server-sent events pushed on /api/stream. */
export type StreamEvent =
  | { type: 'notification'; notification: Notification }
  | { type: 'ping' };

export const apiErrorSchema = z.object({ error: z.string(), message: z.string() });
export type ApiError = z.infer<typeof apiErrorSchema>;
