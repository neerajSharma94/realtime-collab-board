export const ROLES = ['owner', 'editor', 'viewer'] as const;
export type Role = (typeof ROLES)[number];

const RANK: Record<Role, number> = { viewer: 0, editor: 1, owner: 2 };

/** True if `role` grants at least the permissions of `required`. */
export function hasRole(role: Role | null | undefined, required: Role): boolean {
  if (!role) return false;
  return RANK[role] >= RANK[required];
}

export const canEdit = (role: Role | null | undefined): boolean => hasRole(role, 'editor');
export const canManage = (role: Role | null | undefined): boolean => hasRole(role, 'owner');
