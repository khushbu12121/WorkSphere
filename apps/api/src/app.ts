import cookieParser from "cookie-parser";
import cors from "cors";
import express, { Router } from "express";
import rateLimit from "express-rate-limit";
import helmet from "helmet";
import pinoHttp from "pino-http";
import swaggerUi from "swagger-ui-express";
import { env } from "./config/env";
import { pingDb } from "./db/client";
import { loadOpenApi } from "./docs/openapi";
import { logger } from "./lib/logger";
import { inc, renderMetrics } from "./lib/metrics";
import { pingRedis } from "./lib/redis";
import { authenticate, requireOrg, requirePlatformAdmin } from "./middleware/auth";
import { errorHandler, notFoundHandler, requestId, requestTimeout } from "./middleware/common";
import { adminRouter } from "./modules/admin/routes";
import { analyticsRouter } from "./modules/analytics/routes";
import { auditRouter } from "./modules/audit/routes";
import { authRouter, meRouter } from "./modules/auth/routes";
import { dashboardRouter } from "./modules/dashboard/routes";
import { notificationsRouter } from "./modules/notifications/routes";
import { orgRouter, orgsRouter, teamsRouter } from "./modules/orgs/routes";
import { calendarRouter, milestonesRouter, projectsRouter } from "./modules/projects/routes";
import { attachmentsRouter, subtasksRouter, tasksRouter } from "./modules/tasks/routes";
import { billingRouter, webhooksRouter } from "./modules/webhooks/routes";
import { workflowsRouter } from "./modules/workflows/routes";

export function createApp() {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", 1);
  app.use(requestId);
  app.use(pinoHttp({ logger, genReqId: (req) => (req as express.Request).id, autoLogging: { ignore: (req) => req.url?.startsWith("/health") ?? false },
    customProps: (req) => ({ requestId: (req as express.Request).id }) }));
  app.use(helmet({ contentSecurityPolicy: false, crossOriginResourcePolicy: { policy: "cross-origin" } }));
  app.use(cors({ origin: env.CORS_ORIGINS.split(",").map((s) => s.trim()), credentials: true, exposedHeaders: ["X-Request-Id", "ETag"] }));
  app.use((req, res, next) => { res.on("finish", () => inc("http_requests_total", { method: req.method, status: res.statusCode })); next(); });

  // Health / readiness / metrics (unauthenticated, no tenant data)
  app.get("/health", (_req, res) => { res.json({ status: "ok", service: "worksphere-api", uptime: process.uptime() }); });
  app.get("/health/ready", async (_req, res) => {
    const [dbOk, redisOk] = await Promise.all([pingDb(), pingRedis()]);
    // Redis is degraded-not-fatal: the outbox keeps jobs until Redis returns.
    res.status(dbOk ? 200 : 503).json({ status: dbOk ? (redisOk ? "ready" : "degraded") : "unavailable", checks: { database: dbOk ? "up" : "down", redis: redisOk ? "up" : "down" } });
  });
  app.get("/metrics", (_req, res) => { res.type("text/plain").send(renderMetrics()); });

  // Webhooks need the raw body for signature verification → mounted before the JSON parser.
  app.use("/api/v1/webhooks", webhooksRouter);

  app.use(express.json({ limit: "1mb" }));
  app.use(cookieParser());
  app.use("/api", rateLimit({ windowMs: 60_000, limit: env.NODE_ENV === "test" ? 100000 : 600, standardHeaders: "draft-7", legacyHeaders: false,
    message: { error: { code: "RATE_LIMITED", message: "Too many requests" } } }));
  app.use("/api", requestTimeout);

  const spec = loadOpenApi();
  app.get("/api/openapi.json", (_req, res) => { res.json(spec); });
  app.use("/api/docs", swaggerUi.serve, swaggerUi.setup(spec, { customSiteTitle: "WorkSphere API" }));

  const v1 = Router();
  v1.use("/auth", authRouter);
  v1.use("/me", meRouter);
  v1.use("/orgs", orgsRouter);
  v1.use("/billing", billingRouter);
  v1.use("/admin", authenticate, requirePlatformAdmin, adminRouter);

  // Everything below is tenant-scoped: authenticated + verified membership of X-Org-Id.
  const tenant = Router();
  tenant.use(authenticate, requireOrg);
  tenant.use("/org", orgRouter);
  tenant.use("/teams", teamsRouter);
  tenant.use("/projects", projectsRouter);
  tenant.use("/milestones", milestonesRouter);
  tenant.use("/tasks", tasksRouter);
  tenant.use("/subtasks", subtasksRouter);
  tenant.use("/attachments", attachmentsRouter);
  tenant.use("/workflows", workflowsRouter);
  tenant.use("/notifications", notificationsRouter);
  tenant.use("/dashboard", dashboardRouter);
  tenant.use("/analytics", analyticsRouter);
  tenant.use("/audit-logs", auditRouter);
  tenant.use("/calendar", calendarRouter);
  v1.use(tenant);

  app.use("/api/v1", v1);
  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
