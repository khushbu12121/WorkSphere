import type { OrgRole } from "../db/schema";

/**
 * Central permission matrix. Authorization is evaluated on the server for every request;
 * the frontend only uses the same matrix to hide controls.
 */
export const PERMISSIONS = {
  "org:update": ["OWNER"],
  "members:read": ["OWNER", "PROJECT_MANAGER", "MEMBER", "AUDITOR"],
  "members:invite": ["OWNER", "PROJECT_MANAGER"],
  "members:manage": ["OWNER"],
  "teams:manage": ["OWNER", "PROJECT_MANAGER"],
  "project:create": ["OWNER", "PROJECT_MANAGER"],
  "project:update": ["OWNER", "PROJECT_MANAGER"],
  "project:delete": ["OWNER"],
  "task:create": ["OWNER", "PROJECT_MANAGER", "MEMBER"],
  "task:update": ["OWNER", "PROJECT_MANAGER", "MEMBER"],
  "task:delete": ["OWNER", "PROJECT_MANAGER"],
  "comment:create": ["OWNER", "PROJECT_MANAGER", "MEMBER"],
  "workflow:manage": ["OWNER", "PROJECT_MANAGER"],
  "audit:read": ["OWNER", "AUDITOR"],
  "analytics:read": ["OWNER", "PROJECT_MANAGER", "MEMBER", "AUDITOR"],
} as const satisfies Record<string, readonly OrgRole[]>;

export type Permission = keyof typeof PERMISSIONS;

export function can(role: OrgRole | undefined, perm: Permission): boolean {
  return !!role && (PERMISSIONS[perm] as readonly OrgRole[]).includes(role);
}
