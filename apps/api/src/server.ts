import http from "node:http";
import { env } from "./config/env";
import { createApp } from "./app";
import { pool } from "./db/client";
import { closeQueues } from "./jobs/queue";
import { logger } from "./lib/logger";
import { REALTIME_CHANNEL, type RealtimeMessage } from "./lib/realtime";
import { closeRedis } from "./lib/redis";
import { createSocketServer } from "./lib/socket";

const app = createApp();
const server = http.createServer(app);
const io = createSocketServer(server);

// Relay events published by the worker process via Redis pub/sub.
if (!env.QUEUE_INLINE) {
  import("ioredis").then(({ default: IORedis }) => {
    const sub = new IORedis(env.REDIS_URL, { maxRetriesPerRequest: null });
    sub.on("error", (e) => logger.warn({ err: e.message }, "realtime subscriber error"));
    sub.subscribe(REALTIME_CHANNEL).catch(() => undefined);
    sub.on("message", (_ch, raw) => {
      try {
        const m = JSON.parse(raw) as RealtimeMessage;
        io.to(m.room).emit(m.event, m.data);
      } catch { /* ignore malformed */ }
    });
  });
}

server.listen(env.PORT, () => logger.info({ port: env.PORT }, "WorkSphere API listening"));

async function shutdown(sig: string) {
  logger.info({ sig }, "shutting down gracefully");
  io.close();
  server.close(async () => {
    await closeQueues();
    await closeRedis();
    await pool.end();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));
