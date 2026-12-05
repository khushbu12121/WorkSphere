import type { Server } from "socket.io";
import { env } from "../config/env";
import { logger } from "./logger";

export const REALTIME_CHANNEL = "worksphere:realtime";
export interface RealtimeMessage { room: string; event: string; data: unknown }

let io: Server | null = null;
export function attachIo(server: Server) { io = server; }

/**
 * Emits to a Socket.IO room. In the API process the event goes straight to connected sockets;
 * in the worker process it is published on Redis and relayed by the API's subscriber.
 */
export async function emitRealtime(msg: RealtimeMessage) {
  if (io) {
    io.to(msg.room).emit(msg.event, msg.data);
    return;
  }
  if (env.QUEUE_INLINE) return;
  try {
    const { redis } = await import("./redis");
    await redis().publish(REALTIME_CHANNEL, JSON.stringify(msg));
  } catch (e) {
    logger.warn({ err: (e as Error).message }, "realtime publish failed (non-fatal)");
  }
}

export const toOrg = (orgId: string, event: string, data: unknown) => emitRealtime({ room: `org:${orgId}`, event, data });
export const toUser = (userId: string, event: string, data: unknown) => emitRealtime({ room: `user:${userId}`, event, data });
