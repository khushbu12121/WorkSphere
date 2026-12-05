export class AppError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: unknown,
  ) {
    super(message);
  }
}
export const badRequest = (msg: string, details?: unknown) => new AppError(400, "BAD_REQUEST", msg, details);
export const unauthorized = (msg = "Authentication required") => new AppError(401, "UNAUTHORIZED", msg);
export const forbidden = (msg = "You do not have permission to perform this action") => new AppError(403, "FORBIDDEN", msg);
/** Cross-tenant lookups return 404 (not 403) so resource existence is never leaked across organizations. */
export const notFound = (entity = "Resource") => new AppError(404, "NOT_FOUND", `${entity} not found`);
export const conflict = (msg: string, details?: unknown) => new AppError(409, "CONFLICT", msg, details);
export const unavailable = (code: string, msg: string) => new AppError(503, code, msg);
