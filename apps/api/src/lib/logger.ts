import pino from "pino";
import { env } from "../config/env";

export const logger = pino({
  level: env.NODE_ENV === "test" ? "silent" : env.LOG_LEVEL,
  base: { service: process.env.SERVICE_NAME ?? (/worker/.test(process.argv[1] ?? "") ? "worksphere-worker" : "worksphere-api") },
  redact: { paths: ["req.headers.authorization", "req.headers.cookie", "*.password", "*.passwordHash", "*.token"], remove: true },
  timestamp: pino.stdTimeFunctions.isoTime,
});
