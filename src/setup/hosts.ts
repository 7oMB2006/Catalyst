import { execFile } from "node:child_process";
import { access, readFile, rename, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { SetupError } from "./config.js";

export const HOST_STARTUP_TIMEOUT_SEC = 120;
export const HOST_TOOL_TIMEOUT_SEC = 1900;
export const CLAUDE_TOOL_TIMEOUT_MS = HOST_TOOL_TIMEOUT_SEC * 1000;

export function launchConfig(node: string, entry: string, file: string) {
  return { type: "stdio" as const, command: node, args: [entry], env: { DOTENV_CONFIG_PATH: file } };
}
type Launch = ReturnType<typeof launchConfig>;
export type RunHost = (host: "codex" | "claude", args: string[]) => Promise<{ code: number | string | null; stdout: string }>;

export interface HostStatus {
  configured: boolean;
  entryMatches: boolean;
  startupTimeoutSec: number | null;
  toolTimeoutSec: number | null;
  needsRepair: boolean;
  message?: string;
}

export interface HostRegistrationResult extends HostStatus {
  status: "registered" | "already-registered" | "timeout-updated" | "needs-repair";
}

export function hostRunner(env: NodeJS.ProcessEnv, cwd: string): RunHost {
  return (host, args) => new Promise(resolve => {
    // Native executables on PATH. No shell and no browser-supplied commands.
    execFile(process.platform === "win32" ? host + ".exe" : host, args, {
      env, cwd, timeout: 120_000, maxBuffer: 256 * 1024, windowsHide: true,
    }, (error, stdout) => resolve({ code: error ? error.code ?? null : 0, stdout }));
  });
}

function ensureHost(result: Awaited<ReturnType<RunHost>>, host: string) {
  if (result.code === "ENOENT") throw new SetupError(404, host + " CLI is not on PATH. Install it or copy the configuration below.");
  if (result.code !== 0) throw new SetupError(409, host + " did not save the entry. Check its CLI and any existing Catalyst entry.");
}

function sameLaunch(current: Record<string, unknown> | undefined, launch: Launch): boolean {
  const transport = (current?.transport ?? current) as Record<string, unknown> | undefined;
  if (!transport || transport.type !== "stdio" || transport.command !== launch.command) return false;
  if (JSON.stringify(transport.args) !== JSON.stringify(launch.args)) return false;
  const env = (transport.env ?? {}) as Record<string, unknown>;
  return Object.keys(env).length === 1 && env.DOTENV_CONFIG_PATH === launch.env.DOTENV_CONFIG_PATH
    && !(transport.env_vars as unknown[] | undefined)?.length;
}

function numberOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function parseHostJson(host: "codex" | "claude", result: Awaited<ReturnType<RunHost>>): Record<string, unknown> | undefined {
  if (result.code === "ENOENT") throw new SetupError(404, host === "codex" ? "Codex CLI is not on PATH." : "Claude Code CLI is not on PATH.");
  if (result.code !== 0) return undefined;
  try {
    const value = JSON.parse(result.stdout) as unknown;
    if (Array.isArray(value)) return value.find((entry) => entry?.name === "catalyst") as Record<string, unknown> | undefined;
    return value && typeof value === "object" ? value as Record<string, unknown> : undefined;
  } catch { return undefined; }
}

async function readHostEntry(host: "codex" | "claude", run: RunHost, env: NodeJS.ProcessEnv = process.env): Promise<Record<string, unknown> | undefined> {
  if (host === "claude") {
    const file = path.join(env.CLAUDE_CONFIG_DIR?.trim() || homedir(), ".claude.json");
    try {
      const value = JSON.parse(await readFile(file, "utf8")) as { mcpServers?: Record<string, unknown> };
      const entry = value?.mcpServers?.catalyst;
      return entry && typeof entry === "object" && !Array.isArray(entry) ? entry as Record<string, unknown> : undefined;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
      throw new SetupError(409, "Claude Code configuration could not be read. Check ~/.claude.json or CLAUDE_CONFIG_DIR.");
    }
  }
  const direct = parseHostJson(host, await run(host, ["mcp", "get", "catalyst", "--json"]));
  if (direct) return direct;
  return parseHostJson(host, await run(host, ["mcp", "list", "--json"]));
}

export async function readHostStatus(host: unknown, launch: Launch, run: RunHost, env: NodeJS.ProcessEnv = process.env): Promise<HostStatus> {
  if (host !== "codex" && host !== "claude") throw new SetupError(400, "Choose a supported host.");
  const entry = await readHostEntry(host, run, env);
  if (!entry) return { configured: false, entryMatches: false, startupTimeoutSec: null, toolTimeoutSec: null, needsRepair: false, message: host === "codex" ? "Codex 尚未接入 Catalyst。" : "Claude Code 尚未接入 Catalyst。" };
  const transport = (entry.transport ?? entry) as Record<string, unknown>;
  const rawTimeout = host === "codex" ? entry.tool_timeout_sec : transport.timeout ?? entry.timeout;
  const toolTimeoutSec = host === "claude" && typeof rawTimeout === "number" && rawTimeout >= 1000 ? rawTimeout / 1000 : numberOrNull(rawTimeout);
  const startupTimeoutSec = numberOrNull(entry.startup_timeout_sec);
  const entryMatches = sameLaunch(entry, launch);
  const startupReady = host === "claude" || (startupTimeoutSec ?? 0) >= HOST_STARTUP_TIMEOUT_SEC;
  const needsRepair = !entryMatches || !startupReady || (toolTimeoutSec ?? 0) < HOST_TOOL_TIMEOUT_SEC;
  return {
    configured: true, entryMatches, startupTimeoutSec, toolTimeoutSec, needsRepair,
    message: needsRepair ? "宿主配置存在，但启动超时或工具超时低于推荐值。" : "宿主配置已就绪。",
  };
}

function codexConfigFile(env: NodeJS.ProcessEnv): string {
  return path.join(env.CODEX_HOME?.trim() || path.join(homedir(), ".codex"), "config.toml");
}

async function patchCodexTimeouts(env: NodeJS.ProcessEnv): Promise<void> {
  const file = codexConfigFile(env);
  let source: string;
  try { source = await readFile(file, "utf8"); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") throw new SetupError(409, "Codex config.toml was not found after registration.");
    throw error;
  }
  const eol = source.includes("\r\n") ? "\r\n" : "\n";
  const lines = source.split(/\r?\n/);
  const header = lines.findIndex((line) => /^\[mcp_servers\.(?:catalyst|"catalyst")\][ \t]*$/.test(line.trim()));
  if (header < 0) throw new SetupError(409, "Codex did not create a catalyst MCP entry.");
  let end = header + 1;
  while (end < lines.length && !/^\s*\[/.test(lines[end])) end++;
  const body = lines.slice(header + 1, end).filter((line) => !/^\s*(?:startup_timeout_sec|tool_timeout_sec)\s*=/.test(line));
  body.unshift(`startup_timeout_sec = ${HOST_STARTUP_TIMEOUT_SEC}`, `tool_timeout_sec = ${HOST_TOOL_TIMEOUT_SEC}`);
  const next = [...lines.slice(0, header + 1), ...body, ...lines.slice(end)].join(eol);
  const temporary = `${file}.${process.pid}.${Date.now()}.tmp`;
  try {
    await writeFile(temporary, next, { mode: 0o600 });
    await rename(temporary, file);
  } finally { await rm(temporary, { force: true }); }
}

export async function registerHost(host: unknown, launch: Launch, run: RunHost, options: { repair?: boolean; env?: NodeJS.ProcessEnv } = {}): Promise<HostRegistrationResult> {
  if (host !== "codex" && host !== "claude") throw new SetupError(400, "Choose a supported host.");
  const env = options.env ?? process.env;
  const before = await readHostStatus(host, launch, run, env);
  if (host === "codex") {
    if (before.configured && !before.entryMatches) throw new SetupError(409, "Codex already has a different entry named catalyst. Review that entry in Codex first.");
    if (before.configured && !before.needsRepair) return { ...before, status: "already-registered" };
    if (!before.configured) {
      ensureHost(await run(host, [
        "mcp", "add", "catalyst", "--env", "DOTENV_CONFIG_PATH=" + launch.env.DOTENV_CONFIG_PATH, "--", launch.command, ...launch.args,
      ]), "Codex");
    }
    await patchCodexTimeouts(options.env ?? process.env);
    return { ...await readHostStatus(host, launch, run, env), status: before.configured ? "timeout-updated" : "registered" };
  }

  const claudeLaunch = { ...launch, timeout: CLAUDE_TOOL_TIMEOUT_MS };
  if (before.configured) {
    if (!before.entryMatches) throw new SetupError(409, "Claude Code already has a different entry named catalyst. Review that entry first.");
    if (!before.needsRepair) return { ...before, status: "already-registered" };
    if (!options.repair) return { ...before, status: "needs-repair" };
    ensureHost(await run(host, ["mcp", "remove", "--scope", "user", "catalyst"]), "Claude Code");
  }
  ensureHost(await run(host, ["mcp", "add-json", "--scope", "user", "catalyst", JSON.stringify(claudeLaunch)]), "Claude Code");
  return { ...await readHostStatus(host, launch, run, env), status: before.configured ? "timeout-updated" : "registered" };
}

export async function requireEntry(entry: string) {
  try { await access(entry); }
  catch { throw new SetupError(409, "Build Catalyst with npm run build before connecting a host."); }
}
