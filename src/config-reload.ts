import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { parse } from "dotenv";

// Captured before dotenv/config is evaluated by the MCP entry points. Host
// environment overrides must remain authoritative when a saved config reloads.
const hostEnvironment = { ...process.env };
const managedKeys = new WeakMap<NodeJS.ProcessEnv, Set<string>>();
const appliedNonce = new WeakMap<NodeJS.ProcessEnv, string>();
let watcher: NodeJS.Timeout | undefined;

export function catalystEnvFile(env: NodeJS.ProcessEnv = process.env): string {
  return env.DOTENV_CONFIG_PATH ?? path.resolve(process.cwd(), ".env");
}

export function catalystReloadFile(env: NodeJS.ProcessEnv = process.env): string {
  return env.CATALYST_RELOAD_FILE ?? `${catalystEnvFile(env)}.catalyst-reload.json`;
}

function keysFor(env: NodeJS.ProcessEnv): Set<string> {
  let keys = managedKeys.get(env);
  if (!keys) { keys = new Set(); managedKeys.set(env, keys); }
  return keys;
}

async function readEnvFile(file: string): Promise<Record<string, string>> {
  try { return parse(await readFile(file, "utf8")); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw error;
  }
}

async function initializeManagedKeys(env: NodeJS.ProcessEnv, hostEnv: NodeJS.ProcessEnv, file: string): Promise<void> {
  const values = await readEnvFile(file);
  for (const key of Object.keys(values)) if (hostEnv[key] === undefined) keysFor(env).add(key);
}

async function readReloadRequest(file: string): Promise<string | undefined> {
  try {
    const value = JSON.parse(await readFile(file, "utf8")) as { nonce?: unknown };
    return typeof value?.nonce === "string" && value.nonce ? value.nonce : undefined;
  } catch { return undefined; }
}

export async function requestConfigReload(file = catalystReloadFile()): Promise<{ nonce: string }> {
  await mkdir(path.dirname(file), { recursive: true });
  const nonce = randomUUID();
  const temporary = `${file}.${randomUUID()}.tmp`;
  await writeFile(temporary, JSON.stringify({ nonce, requested_at: new Date().toISOString() }), { mode: 0o600 });
  await rename(temporary, file);
  return { nonce };
}

export interface ConfigReloadOptions {
  envFile?: string;
  reloadFile?: string;
  env?: NodeJS.ProcessEnv;
  hostEnv?: NodeJS.ProcessEnv;
}

/** Apply one requested reload while preserving host-level environment overrides. */
export async function applyConfigReload(options: ConfigReloadOptions = {}): Promise<boolean> {
  const env = options.env ?? process.env;
  const hostEnv = options.hostEnv ?? hostEnvironment;
  const reloadFile = options.reloadFile ?? catalystReloadFile(env);
  const nonce = await readReloadRequest(reloadFile);
  if (!nonce || appliedNonce.get(env) === nonce) return false;
  const values = await readEnvFile(options.envFile ?? catalystEnvFile(env));
  const keys = keysFor(env);
  for (const key of keys) {
    if (!(key in values) && hostEnv[key] === undefined) delete env[key];
  }
  for (const [key, value] of Object.entries(values)) {
    if (hostEnv[key] !== undefined) continue;
    env[key] = value;
    keys.add(key);
  }
  appliedNonce.set(env, nonce);
  return true;
}

/** MCP stdio processes are host-managed; watch a local request instead of killing them. */
export function startConfigReloadWatcher(): void {
  if (watcher) return;
  void initializeManagedKeys(process.env, hostEnvironment, catalystEnvFile()).catch(() => undefined);
  watcher = setInterval(() => { void applyConfigReload().catch(() => undefined); }, 500);
  watcher.unref();
}
