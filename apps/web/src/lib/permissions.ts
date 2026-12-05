export type Role = "OWNER" | "PROJECT_MANAGER" | "MEMBER" | "AUDITOR";

/** Mirror of the server's permission matrix — used only to hide controls; the API enforces it. */
const P = {
  "org:update": ["OWNER"],
  "members:invite": ["OWNER", "PROJECT_MANAGER"],
  "members:manage": ["OWNER"],
  "teams:manage": ["OWNER", "PROJECT_MANAGER"],
  "project:create": ["OWNER", "PROJECT_MANAGER"],
  "project:update": ["OWNER", "PROJECT_MANAGER"],
  "task:create": ["OWNER", "PROJECT_MANAGER", "MEMBER"],
  "task:update": ["OWNER", "PROJECT_MANAGER", "MEMBER"],
  "task:delete": ["OWNER", "PROJECT_MANAGER"],
  "comment:create": ["OWNER", "PROJECT_MANAGER", "MEMBER"],
  "workflow:manage": ["OWNER", "PROJECT_MANAGER"],
  "audit:read": ["OWNER", "AUDITOR"],
} as const satisfies Record<string, readonly Role[]>;

export type Permission = keyof typeof P;
export const can = (role: Role | undefined | null, perm: Permission) => !!role && (P[perm] as readonly Role[]).includes(role);

export const ROLE_LABEL: Record<Role, string> = { OWNER: "Owner", PROJECT_MANAGER: "Project Manager", MEMBER: "Team Member", AUDITOR: "Auditor" };
