// The live timer, through TaskNotes' local HTTP API (desktop only).
//
// This is the one place Stride reads `.obsidian/`: the TaskNotes plugin's `data.json`, and only
// `enableAPI`, `apiPort` and `apiAuthToken`. The token stays in a private field: it is never
// printed, logged, written to a note, passed as an argument, or included in an error.
// Requests go only to 127.0.0.1. When Obsidian is closed or the API is off, calls fail loudly
// with the fix; they are never retried and never fall back to anything else.

import { StrideError } from "./errors.ts";
import { inVault, readText } from "./vault.ts";

export const TASKNOTES_DATA = ".obsidian/plugins/tasknotes/data.json";
const HOST = "127.0.0.1";
const TIMEOUT_MS = 5000;
const LOOPBACK = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);

export interface TimerState {
  /** True while a Pomodoro is counting down. */
  running: boolean;
  /** A session exists (running or paused). */
  active: boolean;
  paused: boolean;
  /** The task the session belongs to (vault-relative path), if any. */
  taskId: string | null;
  sessionType: string | null;
  secondsRemaining: number | null;
  /** Tasks with time tracking running right now (vault-relative paths). */
  trackingTaskIds: string[];
}

type Json = Record<string, unknown>;
const isObj = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);

const FIX_OPEN = "Open Obsidian with this vault, check Settings → TaskNotes → HTTP API is on, then try again. Time already spent on a task can still be added to the task note as a finished time entry.";

export class TaskNotesClient {
  readonly port: number;
  #token: string;

  private constructor(port: number, token: string) {
    this.port = port;
    this.#token = token;
  }

  /** Read the API settings from the vault's TaskNotes plugin. */
  static fromVault(root: string): TaskNotesClient {
    const text = readText(inVault(root, TASKNOTES_DATA));
    if (text === null) {
      throw new StrideError("tasknotes_not_found", "TaskNotes' settings weren't found in this vault.", "Install and enable the TaskNotes plugin in Obsidian, open its settings once, then try again.");
    }
    let data: unknown;
    try {
      data = JSON.parse(text);
    } catch {
      throw new StrideError("tasknotes_settings_unreadable", "TaskNotes' settings file couldn't be read.", "Open Obsidian so TaskNotes rewrites its settings, then try again.");
    }
    if (!isObj(data)) throw new StrideError("tasknotes_settings_unreadable", "TaskNotes' settings file couldn't be read.", "Open Obsidian so TaskNotes rewrites its settings, then try again.");
    return TaskNotesClient.fromSettings(data);
  }

  /** Build a client from the plugin's settings object (only three keys are read). */
  static fromSettings(data: Json): TaskNotesClient {
    // TaskNotes binds to 127.0.0.1 today. If a future version adds a bind address, refuse anything but loopback.
    for (const key of ["apiHost", "apiBindAddress", "apiBindHost", "apiBind"]) {
      const v = data[key];
      if (typeof v === "string" && v !== "" && !LOOPBACK.has(v.trim().toLowerCase())) {
        throw new StrideError("api_not_loopback", "TaskNotes' HTTP API is set to listen beyond this computer.", "In Settings → TaskNotes → HTTP API, bind it to 127.0.0.1 (localhost only). Stride won't use it otherwise.");
      }
    }
    if (data.enableAPI !== true) {
      throw new StrideError("api_disabled", "TaskNotes' HTTP API is turned off, so the timer can't be controlled.", "In Obsidian, open Settings → TaskNotes → HTTP API, turn it on and set an auth token, then try again.");
    }
    const port = data.apiPort === undefined ? 8080 : Number(data.apiPort);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      throw new StrideError("api_bad_port", "TaskNotes' HTTP API port isn't a valid port number.", "Set a port such as 8080 in Settings → TaskNotes → HTTP API.");
    }
    const token = typeof data.apiAuthToken === "string" ? data.apiAuthToken.trim() : "";
    if (token === "") {
      throw new StrideError("api_no_token", "TaskNotes' HTTP API has no auth token, so any program on this computer could use it.", "Set an auth token in Settings → TaskNotes → HTTP API (a long random string), then try again.");
    }
    return new TaskNotesClient(port, token);
  }

  /** Never show the token, whatever serialises this object. */
  toJSON(): Json {
    return { host: HOST, port: this.port };
  }

  [Symbol.for("nodejs.util.inspect.custom")](): string {
    return `TaskNotesClient { host: '${HOST}', port: ${this.port} }`;
  }

  #redact(s: string): string {
    return this.#token === "" ? s : s.split(this.#token).join("[redacted]");
  }

  async #request(method: "GET" | "POST", path: string, body?: Json): Promise<unknown> {
    let res: Response;
    try {
      res = await fetch(`http://${HOST}:${this.port}${path}`, {
        method,
        headers: { Authorization: `Bearer ${this.#token}`, ...(body ? { "Content-Type": "application/json" } : {}) },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (err) {
      const cause = (err as { cause?: { code?: string } }).cause?.code ?? (err as Error).name;
      const timedOut = cause === "TimeoutError" || cause === "UND_ERR_CONNECT_TIMEOUT";
      throw new StrideError(
        "obsidian_unreachable",
        timedOut
          ? `TaskNotes didn't answer on port ${this.port} within ${TIMEOUT_MS / 1000} seconds.`
          : `Couldn't reach TaskNotes on port ${this.port}: Obsidian is closed, or its HTTP API is off.`,
        FIX_OPEN,
      );
    }
    const text = await res.text();
    let parsed: unknown = null;
    try {
      parsed = text === "" ? null : JSON.parse(text);
    } catch {
      parsed = null;
    }
    if (res.status === 401 || res.status === 403) {
      throw new StrideError("api_unauthorized", "TaskNotes refused the auth token.", "If you changed the token in TaskNotes' settings, reload Obsidian, then try again.");
    }
    if (!res.ok || (isObj(parsed) && parsed.success === false)) {
      const serverMsg = isObj(parsed) && typeof parsed.error === "string" ? this.#redact(parsed.error) : `HTTP ${res.status}`;
      throw new StrideError("api_error", `TaskNotes said: ${serverMsg}`, "", { status: res.status, path });
    }
    return isObj(parsed) && "data" in parsed ? parsed.data : parsed;
  }

  /** Check the API answers. */
  async health(): Promise<boolean> {
    await this.#request("GET", "/api/health");
    return true;
  }

  /** Read the Pomodoro and time-tracking state. */
  async state(): Promise<TimerState> {
    const pom = await this.#request("GET", "/api/pomodoro/status");
    const active = await this.#request("GET", "/api/time/active");
    if (!isObj(pom) || typeof pom.isRunning !== "boolean" || !isObj(active) || !Array.isArray(active.activeSessions)) {
      throw new StrideError("api_unexpected", "TaskNotes answered in a form Stride doesn't recognise.", "Your TaskNotes version may be newer than this kit supports. Please report it, with your TaskNotes version.");
    }
    const session = isObj(pom.currentSession) ? pom.currentSession : null;
    const tracking = active.activeSessions
      .map((s) => (isObj(s) && isObj(s.task) && typeof s.task.id === "string" ? s.task.id : null))
      .filter((id): id is string => id !== null);
    return {
      running: pom.isRunning,
      active: session !== null,
      paused: session !== null && !pom.isRunning,
      taskId: session && typeof session.taskPath === "string" ? session.taskPath : null,
      sessionType: session && typeof session.type === "string" ? session.type : null,
      secondsRemaining: typeof pom.timeRemaining === "number" ? pom.timeRemaining : null,
      trackingTaskIds: tracking,
    };
  }

  /**
   * Start a Pomodoro on a task (which also starts TaskNotes' time tracking on it), then
   * re-read the state to confirm it took. Refuses if a session already exists.
   */
  async start(taskId: string, minutes?: number): Promise<TimerState> {
    const before = await this.state();
    if (before.active) {
      throw new StrideError("timer_already_active", "A Pomodoro session is already running or paused.", "Stop it first (or ask to reset the timer), then start again.", { taskId: before.taskId, running: before.running });
    }
    if (minutes !== undefined && (!Number.isInteger(minutes) || minutes < 1 || minutes > 240)) {
      throw new StrideError("bad_duration", "A Pomodoro length must be a whole number of minutes from 1 to 240.", "");
    }
    await this.#request("POST", "/api/pomodoro/start", { taskId, ...(minutes ? { duration: minutes } : {}) });
    return this.#confirm((s) => s.running && s.taskId === taskId, "start");
  }

  /** Stop the session. TaskNotes records the time spent on the task's `timeEntries`. */
  async stop(): Promise<TimerState> {
    const before = await this.state();
    if (!before.active) return before;
    await this.#request("POST", "/api/pomodoro/stop");
    return this.#confirm((s) => !s.active, "stop");
  }

  async pause(): Promise<TimerState> {
    const before = await this.state();
    if (!before.running) return before;
    await this.#request("POST", "/api/pomodoro/pause");
    return this.#confirm((s) => s.active && !s.running, "pause");
  }

  async resume(): Promise<TimerState> {
    const before = await this.state();
    if (before.running) return before;
    if (!before.active) throw new StrideError("timer_not_active", "There's no paused session to resume.", "Start a new one on a task instead.");
    await this.#request("POST", "/api/pomodoro/resume");
    return this.#confirm((s) => s.running, "resume");
  }

  async #confirm(ok: (s: TimerState) => boolean, action: string): Promise<TimerState> {
    const after = await this.state();
    if (!ok(after)) {
      throw new StrideError("timer_unconfirmed", `TaskNotes accepted the ${action}, but its state doesn't show it.`, "Check the timer in Obsidian before trying again.", { state: after });
    }
    return after;
  }
}
