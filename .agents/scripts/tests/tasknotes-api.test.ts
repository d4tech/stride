// The timer client against a fake TaskNotes server on 127.0.0.1. The live vault is never touched.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { inspect } from "node:util";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { TaskNotesClient } from "../lib/tasknotes-api.ts";

const TOKEN = "fake-token-7Qx9-do-not-print";

// A tiny stand-in for TaskNotes' Pomodoro API.
let session: { taskPath: string; type: string } | null = null;
let running = false;
const seenAuth: string[] = [];
let server: Server;
let port = 0;

function body(req: IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve) => {
    let s = "";
    req.on("data", (c) => (s += c));
    req.on("end", () => resolve(s ? JSON.parse(s) : {}));
  });
}

before(async () => {
  server = createServer(async (req, res) => {
    seenAuth.push(String(req.headers.authorization));
    const send = (status: number, payload: unknown) => {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(payload));
    };
    if (req.headers.authorization !== `Bearer ${TOKEN}`) return send(401, { success: false, error: "Authentication required" });
    const ok = (data: unknown) => send(200, { success: true, data });
    const fail = (error: string) => send(400, { success: false, error: `${error} (token ${TOKEN})` });
    switch (`${req.method} ${req.url}`) {
      case "GET /api/health":
        return ok({ status: "ok" });
      case "GET /api/pomodoro/status":
        return ok({ isRunning: running, timeRemaining: 1500, currentSession: session });
      case "GET /api/time/active":
        return ok({ activeSessions: running && session ? [{ task: { id: session.taskPath } }] : [] });
      case "POST /api/pomodoro/start": {
        const b = await body(req);
        if (running) return fail("Pomodoro session is already running");
        session = { taskPath: String(b.taskId), type: "work" };
        running = true;
        return ok({ session });
      }
      case "POST /api/pomodoro/pause":
        running = false;
        return ok({});
      case "POST /api/pomodoro/resume":
        running = true;
        return ok({});
      case "POST /api/pomodoro/stop":
        session = null;
        running = false;
        return ok({});
      case "POST /api/broken":
        return fail("Something went wrong");
      default:
        return send(404, { success: false, error: "Not found" });
    }
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  port = (server.address() as AddressInfo).port;
});

after(() => server.close());

function vaultWith(settings: Record<string, unknown> | string): string {
  const root = mkdtempSync(join(tmpdir(), "stride-api-"));
  mkdirSync(join(root, ".obsidian/plugins/tasknotes"), { recursive: true });
  writeFileSync(join(root, ".obsidian/plugins/tasknotes/data.json"), typeof settings === "string" ? settings : JSON.stringify(settings));
  return root;
}

test("start, pause, resume and stop are confirmed by re-reading state; the Bearer token is sent", async () => {
  const client = TaskNotesClient.fromVault(vaultWith({ enableAPI: true, apiPort: port, apiAuthToken: TOKEN, otherSetting: 1 }));
  assert.equal(await client.health(), true);
  let s = await client.start("TaskNotes/Tasks/Write docs.md", 25);
  assert.deepEqual([s.running, s.taskId, s.trackingTaskIds], [true, "TaskNotes/Tasks/Write docs.md", ["TaskNotes/Tasks/Write docs.md"]]);
  await assert.rejects(client.start("TaskNotes/Tasks/Other.md"), { code: "timer_already_active" });
  s = await client.pause();
  assert.deepEqual([s.running, s.paused], [false, true]);
  s = await client.resume();
  assert.equal(s.running, true);
  s = await client.stop();
  assert.equal(s.active, false);
  assert.equal((await client.stop()).active, false); // stopping nothing is a no-op
  await assert.rejects(client.resume(), { code: "timer_not_active" });
  await assert.rejects(client.start("x", 0), { code: "bad_duration" });
  assert.ok(seenAuth.every((a) => a === `Bearer ${TOKEN}`));
});

test("settings are checked before any request", () => {
  const base = { enableAPI: true, apiPort: port, apiAuthToken: TOKEN };
  assert.throws(() => TaskNotesClient.fromVault(mkdtempSync(join(tmpdir(), "stride-api-"))), { code: "tasknotes_not_found" });
  assert.throws(() => TaskNotesClient.fromVault(vaultWith("{")), { code: "tasknotes_settings_unreadable" });
  assert.throws(() => TaskNotesClient.fromVault(vaultWith({ ...base, enableAPI: false })), { code: "api_disabled" });
  assert.throws(() => TaskNotesClient.fromVault(vaultWith({ ...base, apiAuthToken: " " })), { code: "api_no_token" });
  assert.throws(() => TaskNotesClient.fromVault(vaultWith({ ...base, apiPort: "x" })), { code: "api_bad_port" });
  assert.throws(() => TaskNotesClient.fromVault(vaultWith({ ...base, apiHost: "0.0.0.0" })), { code: "api_not_loopback" });
  assert.doesNotThrow(() => TaskNotesClient.fromVault(vaultWith({ ...base, apiHost: "localhost" })));
});

test("a wrong token, a server error and a closed port fail loudly, never showing the token", async () => {
  const wrong = TaskNotesClient.fromSettings({ enableAPI: true, apiPort: port, apiAuthToken: "wrong" });
  await assert.rejects(wrong.state(), { code: "api_unauthorized" });

  const client = TaskNotesClient.fromSettings({ enableAPI: true, apiPort: port, apiAuthToken: TOKEN });
  const closed = TaskNotesClient.fromSettings({ enableAPI: true, apiPort: 1, apiAuthToken: TOKEN });
  const down = await closed.state().catch((e) => e);
  assert.equal(down.code, "obsidian_unreachable");
  assert.match(down.hint, /Open Obsidian/);
  for (const shown of [JSON.stringify(down), String(down.stack), inspect(down), JSON.stringify(client), inspect(client), inspect(client, { showHidden: true })]) {
    assert.ok(!shown.includes(TOKEN), shown);
  }
});

test("a script that fails talking to a closed Obsidian prints the fix, exits 1, and never prints the token", () => {
  const root = vaultWith({ enableAPI: true, apiPort: 1, apiAuthToken: TOKEN });
  const lib = fileURLToPath(new URL("../lib/", import.meta.url));
  const script = `import { runMain } from ${JSON.stringify(lib + "errors.ts")};
    import { TaskNotesClient } from ${JSON.stringify(lib + "tasknotes-api.ts")};
    await runMain(async () => { const c = TaskNotesClient.fromVault(${JSON.stringify(root)}); console.error(c); return c.state(); });`;
  const r = spawnSync(process.execPath, ["--input-type=module", "-e", script], { encoding: "utf8" });
  assert.equal(r.status, 1);
  assert.equal(JSON.parse(r.stdout).code, "obsidian_unreachable");
  assert.ok(!r.stdout.includes(TOKEN) && !r.stderr.includes(TOKEN));
});

test("server error text is redacted", async () => {
  // The fake server reports no session but refuses the start, echoing the token in its error text.
  const client = TaskNotesClient.fromSettings({ enableAPI: true, apiPort: port, apiAuthToken: TOKEN });
  session = null;
  running = true;
  const err = await client.start("b.md").catch((e) => e);
  running = false;
  assert.equal(err.code, "api_error");
  assert.match(err.message, /already running/);
  assert.ok(err.message.includes("[redacted]") && !err.message.includes(TOKEN));
});
