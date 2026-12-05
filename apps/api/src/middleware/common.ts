import type { ErrorRequestHandler, NextFunction, Request, RequestHandler, Response } from "express";
import crypto from "node:crypto";
import { ZodError, type ZodTypeAny } from "zod";
import { env } from "../config/env";
import { AppError } from "../lib/errors";
import { logger } from "../lib/logger";
import { inc } from "../lib/metrics";

export function requestId(req: Request, res: Response, next: NextFunction) {
  const incoming = req.header("x-request-id");
  req.id = incoming && /^[\w-]{8,64}$/.test(incoming) ? incoming : crypto.randomUUID();
  res.setHeader("X-Request-Id", req.id);
  next();
}

/** Fails slow requests with a safe 503 instead of hanging (DB latency drill). */
export function requestTimeout(req: Request, res: Response, next: NextFunction) {
  const t = setTimeout(() => {
    if (!res.headersSent) {
      inc("http_request_timeouts_total");
      logger.warn({ requestId: req.id, path: req.path }, "request timed out");
      res.status(503).json({ error: { code: "REQUEST_TIMEOUT", message: "The service is temporarily slow. Please retry.", requestId: req.id } });
    }
  }, env.REQUEST_TIMEOUT_MS);
  res.on("finish", () => clearTimeout(t));
  res.on("close", () => clearTimeout(t));
  next();
}

type Part = "body" | "query" | "params";
export const validate = (schemas: Partial<Record<Part, ZodTypeAny>>): RequestHandler => (req, _res, next) => {
  try {
    for (const part of Object.keys(schemas) as Part[]) {
      const parsed = schemas[part]!.parse(req[part]);
      if (part === "query") Object.defineProperty(req, "query", { value: parsed, writable: true });
      else (req as unknown as Record<Part, unknown>)[part] = parsed;
    }
    next();
  } catch (e) {
    next(e);
  }
};

export const notFoundHandler: RequestHandler = (req, res) => {
  res.status(404).json({ error: { code: "ROUTE_NOT_FOUND", message: `No route for ${req.method} ${req.path}`, requestId: req.id } });
};

export const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
  if (res.headersSent) return;
  if (err instanceof ZodError) {
    return res.status(422).json({
      error: {
        code: "VALIDATION_ERROR",
        message: "Request validation failed",
        details: err.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
        requestId: req.id,
      },
    });
  }
  if (err instanceof AppError) {
    if (err.status >= 500) logger.error({ requestId: req.id, code: err.code }, err.message);
    return res.status(err.status).json({ error: { code: err.code, message: err.message, details: err.details, requestId: req.id } });
  }
  if (err?.type === "entity.parse.failed") {
    return res.status(400).json({ error: { code: "INVALID_JSON", message: "Malformed JSON body", requestId: req.id } });
  }
  if (err?.code === "LIMIT_FILE_SIZE") {
    return res.status(413).json({ error: { code: "FILE_TOO_LARGE", message: "File exceeds the 10 MB limit", requestId: req.id } });
  }
  // Postgres statement timeout / connection failures → safe 503
  const pgCode = err?.code ?? err?.cause?.code;
  if (pgCode === "57014" || pgCode === "ECONNREFUSED" || /timeout/i.test(String(err?.message))) {
    inc("db_errors_total", { kind: "timeout" });
    logger.error({ requestId: req.id, err: String(err?.message) }, "database unavailable");
    return res.status(503).json({ error: { code: "DATABASE_UNAVAILABLE", message: "Database is temporarily unavailable. Please retry.", requestId: req.id } });
  }
  if (pgCode === "23505") {
    return res.status(409).json({ error: { code: "DUPLICATE", message: "A record with these values already exists", requestId: req.id } });
  }
  if (pgCode === "22P02") {
    return res.status(400).json({ error: { code: "BAD_REQUEST", message: "Malformed identifier", requestId: req.id } });
  }
  logger.error({ requestId: req.id, err }, "unhandled error");
  inc("http_unhandled_errors_total");
  res.status(500).json({ error: { code: "INTERNAL_ERROR", message: "Something went wrong", requestId: req.id } });
};
