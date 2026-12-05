import type http from "node:http";
import { and, eq } from "drizzle-orm";
import { Server } from "socket.io";
import { env } from "../config/env";
import { db } from "../db/client";
import { memberships } from "../db/schema";
import { attachIo } from "./realtime";
import { verifyAccessToken } from "./tokens";

/** Socket.IO: JWT-authenticated; clients join `user:<id>` and, after a membership check, `org:<orgId>`. */
export function createSocketServer(server: http.Server) {
  const io = new Server(server, { cors: { origin: env.CORS_ORIGINS.split(","), credentials: true }, path: "/socket.io" });
  io.use((socket, next) => {
    try {
      const c = verifyAccessToken(String(socket.handshake.auth?.token ?? ""));
      socket.data.userId = c.sub;
      next();
    } catch {
      next(new Error("unauthorized"));
    }
  });
  io.on("connection", (socket) => {
    socket.join(`user:${socket.data.userId}`);
    socket.on("org:join", async (orgId: string, ack?: (ok: boolean) => void) => {
      try {
        const [m] = await db.select({ id: memberships.id }).from(memberships).where(and(eq(memberships.orgId, orgId), eq(memberships.userId, socket.data.userId)));
        if (!m) return ack?.(false);
        for (const r of socket.rooms) if (r.startsWith("org:")) socket.leave(r);
        socket.join(`org:${orgId}`);
        ack?.(true);
      } catch {
        ack?.(false);
      }
    });
  });
  attachIo(io);
  return io;
}
