import { describe, it, expect, beforeAll, afterAll } from "vitest";
import http from "node:http";
import { and, eq } from "drizzle-orm";
import { io as connect, type Socket } from "socket.io-client";
import { app, as, freshSeed, login, type Seed } from "./helpers";
import { createSocketServer } from "../src/lib/socket";
import { db } from "../src/db/client";
import { projects } from "../src/db/schema";

let seed: Seed;
let server: http.Server;
let url: string;
const sockets: Socket[] = [];

const open = (token: string) => new Promise<Socket>((resolve, reject) => {
  const s = connect(url, { auth: { token }, transports: ["websocket"], reconnection: false });
  sockets.push(s);
  s.on("connect", () => resolve(s));
  s.on("connect_error", (e) => reject(e));
});

describe("Real-time updates (Socket.IO)", () => {
  beforeAll(async () => {
    seed = await freshSeed();
    server = http.createServer(app);
    createSocketServer(server);
    await new Promise<void>((r) => server.listen(0, r));
    url = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  });
  afterAll(() => { sockets.forEach((s) => s.close()); server.close(); });

  it("rejects connections without a valid token", async () => {
    await expect(open("garbage")).rejects.toThrow(/unauthorized/);
  });

  it("refuses to join another organization's room", async () => {
    const s = await open((await login("owner@globex.test")).token);
    const ok = await new Promise((r) => s.emit("org:join", seed.acme.id, r));
    expect(ok).toBe(false);
  });

  it("broadcasts task updates to org members and the assignee notification to the user", async () => {
    const devTok = (await login("dev1@acme.test")).token;
    const pmTok = (await login("pm@acme.test")).token;
    const s = await open(devTok);
    expect(await new Promise((r) => s.emit("org:join", seed.acme.id, r))).toBe(true);
    const globex = await open((await login("owner@globex.test")).token);
    await new Promise((r) => globex.emit("org:join", seed.globex.id, r));
    let leaked = false;
    globex.on("task:created", () => (leaked = true));

    const created = new Promise<{ id: string }>((r) => s.once("task:created", r));
    const notified = new Promise<{ title: string }>((r) => s.once("notification:new", r));
    const [web] = await db.select().from(projects).where(and(eq(projects.orgId, seed.acme.id), eq(projects.key, "WEB")));
    const res = await as(pmTok, seed.acme.id).post("/api/v1/tasks").send({ projectId: web.id, title: "Realtime task", assigneeId: seed.users.dev1.id });
    expect((await created).id).toBe(res.body.data.id);
    expect((await notified).title).toMatch(/Realtime task/);

    const updated = new Promise<{ id: string; version: number }>((r) => s.once("task:updated", r));
    await as(pmTok, seed.acme.id).patch(`/api/v1/tasks/${res.body.data.id}`).send({ version: 1, status: "IN_PROGRESS" });
    expect(await updated).toMatchObject({ id: res.body.data.id, version: 2 });
    await new Promise((r) => setTimeout(r, 100));
    expect(leaked).toBe(false);
  });
});
