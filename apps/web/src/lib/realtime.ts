"use client";

import { useEffect } from "react";
import { io, type Socket } from "socket.io-client";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { tokenStore } from "./api";

let socket: Socket | null = null;

/** Connects to Socket.IO with the in-memory JWT, joins the active org room and invalidates queries on events. */
export function useRealtime(orgId: string | null, userId: string | null) {
  const qc = useQueryClient();
  useEffect(() => {
    if (!orgId || !userId || !tokenStore.get()) return;
    const url = process.env.NEXT_PUBLIC_WS_URL ?? "http://localhost:4000";
    socket = io(url, { auth: (cb) => cb({ token: tokenStore.get() }), transports: ["websocket", "polling"], reconnectionDelayMax: 10000 });
    socket.on("connect", () => socket?.emit("org:join", orgId));
    const invalidateTasks = (e: { id?: string; projectId?: string }) => {
      qc.invalidateQueries({ queryKey: ["tasks"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      if (e?.id) qc.invalidateQueries({ queryKey: ["task", e.id] });
      if (e?.projectId) qc.invalidateQueries({ queryKey: ["project", e.projectId] });
    };
    socket.on("task:created", invalidateTasks);
    socket.on("task:updated", invalidateTasks);
    socket.on("task:deleted", invalidateTasks);
    socket.on("task:commented", (e: { id: string }) => qc.invalidateQueries({ queryKey: ["task", e.id] }));
    socket.on("project:updated", () => qc.invalidateQueries({ queryKey: ["projects"] }));
    socket.on("notification:new", (n: { title: string }) => {
      qc.invalidateQueries({ queryKey: ["notifications"] });
      toast(n.title, { description: "New notification" });
    });
    return () => { socket?.close(); socket = null; };
  }, [orgId, userId, qc]);
}
