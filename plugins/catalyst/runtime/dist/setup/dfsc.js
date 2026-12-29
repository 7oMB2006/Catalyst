import { createRequire as __dfscCreateRequire } from "node:module"; const require = __dfscCreateRequire(import.meta.url);
import {
  COOKIE_BROWSERS,
  catalystReloadFile,
  configuredCustomBaseUrl,
  getFfmpegPath,
  inspectDownloader,
  normalizeProviderBaseUrl,
  requestConfigReload,
  serializeNetscapeCookies
} from "../chunk-L4EPEJYU.js";
import "../chunk-TD5MC7CU.js";
import {
  require_main
} from "../chunk-LF7BDYGK.js";
import {
  __toESM
} from "../chunk-MM6YNFLU.js";

// src/setup/config.ts
var import_dotenv = __toESM(require_main(), 1);
import { createHash, randomUUID } from "node:crypto";
import { lstat, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
var fields = [
  "CODEX_VIDEO_PROVIDER",
  "GEMINI_VIDEO_MODEL",
  "STEPFUN_VIDEO_MODEL",
  "STEPFUN_ASR_MODEL",
  "STEPFUN_BASE_URL",
  "CUSTOM_BASE_URL",
  "CUSTOM_VIDEO_MODEL",
  "CUSTOM_ASR_MODEL",
  "FFMPEG_PATH",
  "YTDLP_PATH",
  "YTDLP_PYTHON",
  "BILIBILI_COOKIES_FILE",
  "BILIBILI_COOKIES_FROM_BROWSER",
  "XIAOHONGSHU_COOKIES_FILE",
  "XIAOHONGSHU_COOKIES_FROM_BROWSER"
];
var secrets = ["GEMINI_API_KEY", "STEPFUN_API_KEY", "CUSTOM_API_KEY"];
var SetupError = class extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
  status;
};
function envConfiguration(file, env) {
  return {
    read: () => configState(file, env),
    environment: () => configEnvironment(file, env),
    save: (revision, values) => saveConfig(file, revision, values)
  };
}
async function readConfig(file) {
  let source;
  try {
    const info = await lstat(file);
    if (!info.isFile() || info.size > 256 * 1024) throw new SetupError(422, "Select a regular .env file smaller than 256 KiB.");
    source = await readFile(file, "utf8");
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    source = "";
  }
  return { source, values: (0, import_dotenv.parse)(source), revision: createHash("sha256").update(source).digest("hex") };
}
async function configState(file, env) {
  const { revision, values } = await readConfig(file);
  return {
    revision,
    values: Object.fromEntries(fields.map((key) => [key, values[key] ?? ""])),
    configured: Object.fromEntries(secrets.map((key) => [key, Boolean((env[key] ?? values[key])?.trim())])),
    overrides: [...fields, ...secrets].filter((key) => env[key] !== void 0)
  };
}
async function configEnvironment(file, env) {
  return { ...(await readConfig(file)).values, ...env };
}
function assignment(key, value) {
  for (const quote of ["'", '"', "`", ""]) {
    const line = key + "=" + quote + value + quote;
    if ((0, import_dotenv.parse)(line)[key] === value) return line;
  }
  throw new SetupError(422, "Cannot represent " + key + " as a single-line .env value.");
}
var configWrites = /* @__PURE__ */ new Set();
async function saveConfig(file, revision, values) {
  const key = path.resolve(file);
  if (configWrites.has(key)) throw new SetupError(409, "Another save is running. Try again shortly.");
  configWrites.add(key);
  try {
    return await saveConfigInner(file, revision, values);
  } finally {
    configWrites.delete(key);
  }
}
async function saveConfigInner(file, revision, values) {
  if (typeof revision !== "string" || !values || typeof values !== "object" || Array.isArray(values)) {
    throw new SetupError(400, "Send a configuration revision and settings.");
  }
  const updates = /* @__PURE__ */ new Map();
  for (const [name, value] of Object.entries(values)) {
    const key = name;
    if (![...fields, ...secrets].includes(key) || typeof value !== "string" || /[\x00-\x1f\x7f]/.test(value) || value.length > 4096) {
      throw new SetupError(422, "Send only supported single-line settings.");
    }
    if (key === "CODEX_VIDEO_PROVIDER" && !["gemini", "stepfun", "custom"].includes(value)) {
      throw new SetupError(422, "Choose Gemini, StepFun or Custom.");
    }
    if (key.endsWith("_COOKIES_FROM_BROWSER") && value && !COOKIE_BROWSERS.includes(value.toLowerCase())) {
      throw new SetupError(422, "Choose a supported browser name.");
    }
    if (key === "STEPFUN_BASE_URL" && value) {
      try {
        normalizeProviderBaseUrl(value, "STEPFUN_BASE_URL");
      } catch (error) {
        throw new SetupError(422, error instanceof Error ? error.message : "Enter a valid StepFun API URL.");
      }
    }
    if (key === "CUSTOM_BASE_URL" && value) {
      try {
        normalizeProviderBaseUrl(value, "CUSTOM_BASE_URL", true);
      } catch (error) {
        throw new SetupError(422, error instanceof Error ? error.message : "Enter a valid custom API URL.");
      }
    }
    if (!secrets.includes(key) || value) updates.set(key, value);
  }
  const old = await readConfig(file);
  if (revision !== old.revision) throw new SetupError(409, "The file changed. Reload the page before saving again.");
  const expected = { ...old.values };
  for (const [key, value] of updates) {
    if (!value) delete expected[key];
    else expected[key] = value;
  }
  const eol = old.source.includes("\r\n") ? "\r\n" : "\n";
  const retained = old.source.split(/(?<=\n)/).filter((line) => {
    const key = /^[ \t]*(?:export[ \t]+)?([\w.-]+)[ \t]*(?:=|:[ \t])/.exec(line)?.[1];
    if (!key || !updates.has(key)) return true;
    const standalone = (0, import_dotenv.parse)(line)[key];
    const tail = /^[ \t]*(?:export[ \t]+)?[\w.-]+[ \t]*(?:=|:[ \t])[ \t]*(['"`])/.exec(line)?.[1];
    if (tail && !line.trimEnd().slice(line.indexOf(tail) + 1).includes(tail)) {
      throw new SetupError(422, "Edit the multiline " + key + " setting in the file directly.");
    }
    return standalone === void 0;
  }).join("");
  const patch = [...updates].filter(([, value]) => value).map(([key, value]) => assignment(key, value));
  const next = patch.length ? retained + (retained && !retained.endsWith("\n") ? eol : "") + patch.join(eol) + eol : retained;
  if (Buffer.byteLength(next) > 256 * 1024) throw new SetupError(422, "The settings file would exceed 256 KiB.");
  const roundTrip = (0, import_dotenv.parse)(next);
  if (Object.keys(roundTrip).length !== Object.keys(expected).length || Object.entries(expected).some(([key, value]) => roundTrip[key] !== value)) {
    throw new SetupError(422, "Cannot update this .env layout without affecting other settings.");
  }
  if (next === old.source) return old.revision;
  const tmp = path.join(path.dirname(file), ".catalyst-setup-" + randomUUID() + ".tmp");
  try {
    await writeFile(tmp, next, { flag: "wx", mode: 384 });
    if ((await readConfig(file)).revision !== revision) throw new SetupError(409, "The file changed. Reload the page before saving again.");
    await rename(tmp, file);
  } finally {
    await rm(tmp, { force: true });
  }
  return createHash("sha256").update(next).digest("hex");
}

// src/setup/dfsc-ticket.ts
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
var issuePath = "/.well-known/dfsc-webui/issue";
var redeemPath = "/.well-known/dfsc-webui/redeem";
var token = () => randomBytes(32).toString("base64url");
var encoded = (value) => typeof value === "string" && /^[A-Za-z0-9_-]{43}$/.test(value) && Buffer.from(value, "base64url").toString("base64url") === value;
var denied = () => new SetupError(403, "Open Catalyst from its DFSC plugin page.");
var DfscTickets = class {
  constructor(instance, port, key) {
    this.instance = instance;
    this.port = port;
    if (!encoded(key)) throw denied();
    this.key = Buffer.from(key, "base64url");
  }
  instance;
  port;
  nonces = /* @__PURE__ */ new Map();
  tickets = /* @__PURE__ */ new Map();
  sessions = /* @__PURE__ */ new Map();
  key;
  sign(data) {
    return createHmac("sha256", this.key).update(JSON.stringify(["local-ticket-v1", ...data])).digest();
  }
  expire(now) {
    for (const entries of [this.nonces, this.tickets, this.sessions]) {
      for (const [id, expires] of entries) if (expires <= now) entries.delete(id);
    }
  }
  issue(req, { nonce, at, proof }) {
    const now = Date.now();
    this.expire(now);
    if (Object.keys(req.headers).some((name) => name === "origin" || name.startsWith("sec-fetch-")) || !encoded(nonce) || typeof at !== "number" || !Number.isSafeInteger(at) || Math.abs(at - now) > 1e4 || !encoded(proof) || this.nonces.has(nonce) || this.nonces.size >= 1024 || this.tickets.size >= 1024 || !timingSafeEqual(this.sign(["issue", this.instance, this.port, nonce, at]), Buffer.from(proof, "base64url"))) throw denied();
    const ticket = token();
    this.nonces.set(nonce, at + 10001);
    this.tickets.set(ticket, now + 3e4);
    return { ticket, proof: this.sign(["issued", nonce, ticket]).toString("base64url") };
  }
  redeem({ ticket }) {
    const now = Date.now();
    this.expire(now);
    if (!encoded(ticket) || !this.tickets.delete(ticket)) throw denied();
    const session = token();
    if (this.sessions.size >= 128) this.sessions.delete(this.sessions.keys().next().value);
    this.sessions.set(session, now + 8 * 60 * 60 * 1e3);
    return { session };
  }
  permits(session) {
    return encoded(session) && (this.sessions.get(session) ?? 0) > Date.now();
  }
};

// src/setup/server.ts
import { randomBytes as randomBytes2 } from "node:crypto";
import { createServer } from "node:http";
import { readFile as readFile3 } from "node:fs/promises";

// src/setup/hosts.ts
import { access, readFile as readFile2, rename as rename2, rm as rm2, writeFile as writeFile2 } from "node:fs/promises";
import { homedir } from "node:os";
import path2 from "node:path";
var HOST_STARTUP_TIMEOUT_SEC = 120;
var HOST_TOOL_TIMEOUT_SEC = 1900;
var CLAUDE_TOOL_TIMEOUT_MS = HOST_TOOL_TIMEOUT_SEC * 1e3;
function launchConfig(node, entry, file) {
  return { type: "stdio", command: node, args: [entry], env: { DOTENV_CONFIG_PATH: file } };
}
function ensureHost(result, host) {
  if (result.code === "ENOENT") throw new SetupError(404, host + " CLI is not on PATH. Install it or copy the configuration below.");
  if (result.code !== 0) throw new SetupError(409, host + " did not save the entry. Check its CLI and any existing Catalyst entry.");
}
function sameLaunch(current, launch) {
  const transport = current?.transport ?? current;
  if (!transport || transport.type !== "stdio" || transport.command !== launch.command) return false;
  if (JSON.stringify(transport.args) !== JSON.stringify(launch.args)) return false;
  const env = transport.env ?? {};
  return Object.keys(env).length === 1 && env.DOTENV_CONFIG_PATH === launch.env.DOTENV_CONFIG_PATH && !transport.env_vars?.length;
}
function numberOrNull(value) {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}
function parseHostJson(host, result) {
  if (result.code === "ENOENT") throw new SetupError(404, host === "codex" ? "Codex CLI is not on PATH." : "Claude Code CLI is not on PATH.");
  if (result.code !== 0) return void 0;
  try {
    const value = JSON.parse(result.stdout);
    if (Array.isArray(value)) return value.find((entry) => entry?.name === "catalyst");
    return value && typeof value === "object" ? value : void 0;
  } catch {
    return void 0;
  }
}
async function readHostEntry(host, run, env = process.env) {
  if (host === "claude") {
    const file = path2.join(env.CLAUDE_CONFIG_DIR?.trim() || homedir(), ".claude.json");
    try {
      const value = JSON.parse(await readFile2(file, "utf8"));
      const entry = value?.mcpServers?.catalyst;
      return entry && typeof entry === "object" && !Array.isArray(entry) ? entry : void 0;
    } catch (error) {
      if (error.code === "ENOENT") return void 0;
      throw new SetupError(409, "Claude Code configuration could not be read. Check ~/.claude.json or CLAUDE_CONFIG_DIR.");
    }
  }
  const direct = parseHostJson(host, await run(host, ["mcp", "get", "catalyst", "--json"]));
  if (direct) return direct;
  return parseHostJson(host, await run(host, ["mcp", "list", "--json"]));
}
async function readHostStatus(host, launch, run, env = process.env) {
  if (host !== "codex" && host !== "claude") throw new SetupError(400, "Choose a supported host.");
  const entry = await readHostEntry(host, run, env);
  if (!entry) return { configured: false, entryMatches: false, startupTimeoutSec: null, toolTimeoutSec: null, needsRepair: false, message: host === "codex" ? "Codex \u5C1A\u672A\u63A5\u5165 Catalyst\u3002" : "Claude Code \u5C1A\u672A\u63A5\u5165 Catalyst\u3002" };
  const transport = entry.transport ?? entry;
  const rawTimeout = host === "codex" ? entry.tool_timeout_sec : transport.timeout ?? entry.timeout;
  const toolTimeoutSec = host === "claude" && typeof rawTimeout === "number" && rawTimeout >= 1e3 ? rawTimeout / 1e3 : numberOrNull(rawTimeout);
  const startupTimeoutSec = numberOrNull(entry.startup_timeout_sec);
  const entryMatches = sameLaunch(entry, launch);
  const startupReady = host === "claude" || (startupTimeoutSec ?? 0) >= HOST_STARTUP_TIMEOUT_SEC;
  const needsRepair = !entryMatches || !startupReady || (toolTimeoutSec ?? 0) < HOST_TOOL_TIMEOUT_SEC;
  return {
    configured: true,
    entryMatches,
    startupTimeoutSec,
    toolTimeoutSec,
    needsRepair,
    message: needsRepair ? "\u5BBF\u4E3B\u914D\u7F6E\u5B58\u5728\uFF0C\u4F46\u542F\u52A8\u8D85\u65F6\u6216\u5DE5\u5177\u8D85\u65F6\u4F4E\u4E8E\u63A8\u8350\u503C\u3002" : "\u5BBF\u4E3B\u914D\u7F6E\u5DF2\u5C31\u7EEA\u3002"
  };
}
function codexConfigFile(env) {
  return path2.join(env.CODEX_HOME?.trim() || path2.join(homedir(), ".codex"), "config.toml");
}
async function patchCodexTimeouts(env) {
  const file = codexConfigFile(env);
  let source;
  try {
    source = await readFile2(file, "utf8");
  } catch (error) {
    if (error.code === "ENOENT") throw new SetupError(409, "Codex config.toml was not found after registration.");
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
    await writeFile2(temporary, next, { mode: 384 });
    await rename2(temporary, file);
  } finally {
    await rm2(temporary, { force: true });
  }
}
async function registerHost(host, launch, run, options = {}) {
  if (host !== "codex" && host !== "claude") throw new SetupError(400, "Choose a supported host.");
  const env = options.env ?? process.env;
  const before = await readHostStatus(host, launch, run, env);
  if (host === "codex") {
    if (before.configured && !before.entryMatches) throw new SetupError(409, "Codex already has a different entry named catalyst. Review that entry in Codex first.");
    if (before.configured && !before.needsRepair) return { ...before, status: "already-registered" };
    if (!before.configured) {
      ensureHost(await run(host, [
        "mcp",
        "add",
        "catalyst",
        "--env",
        "DOTENV_CONFIG_PATH=" + launch.env.DOTENV_CONFIG_PATH,
        "--",
        launch.command,
        ...launch.args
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
async function requireEntry(entry) {
  try {
    await access(entry);
  } catch {
    throw new SetupError(409, "Build Catalyst with npm run build before connecting a host.");
  }
}

// src/doctor.ts
import { execFile } from "node:child_process";
import path3 from "node:path";
import { pathToFileURL } from "node:url";
function probeVersion(command, args, timeoutMs = 5e3) {
  return new Promise((resolve) => {
    execFile(command, args, { timeout: timeoutMs, maxBuffer: 128 * 1024, windowsHide: true }, (error, stdout) => {
      resolve({ ok: !error, stdout: error ? "" : String(stdout).trim() });
    });
  });
}
function firstLine(value) {
  return value.split(/\r?\n/)[0]?.trim() ?? "";
}
function configured(value) {
  return Boolean(value?.trim()) && !/^\$\{[^}]+\}$/.test(value.trim());
}
async function detectEjs(command, prefixArgs, run) {
  if (prefixArgs.length) {
    const archive = prefixArgs[0] === "-m" ? "" : prefixArgs[0];
    const result = await run(command, ["-c", "import importlib.util,sys;sys.path.insert(0,sys.argv[1]);print('present' if importlib.util.find_spec('yt_dlp_ejs') else 'absent')", archive], 5e3);
    if (result.ok && result.stdout.trim() === "present") {
      return { id: "ejs", status: "ok", code: "EJS_PRESENT", message: "EJS is importable by the selected downloader runtime. YouTube commands explicitly enable the current Node runtime." };
    }
    if (result.ok && result.stdout.trim() === "absent") {
      return { id: "ejs", status: "warning", code: "EJS_NOT_FOUND", message: "EJS was not found in the selected Python runtime or downloader archive.", hint: "Install yt-dlp[default] in that Python environment, or select an official standalone yt-dlp distribution that includes EJS." };
    }
  }
  return { id: "ejs", status: "warning", code: "EJS_UNCONFIRMED", message: "Offline checks cannot confirm EJS for this downloader installation. YouTube challenge solving has not been tested.", hint: "Use an official yt-dlp distribution with EJS; then verify a public YouTube sample. Node is explicitly enabled by Catalyst's YouTube acquisition path." };
}
async function doctor(options = {}) {
  const env = options.env ?? process.env;
  const run = options.run ?? probeVersion;
  const version = options.nodeVersion ?? process.versions.node;
  const checks = [];
  checks.push(Number(version.split(".")[0]) >= 24 ? { id: "node", status: "ok", code: "NODE_SUPPORTED", message: "Node.js meets Catalyst's minimum version.", executable: process.execPath, version } : { id: "node", status: "error", code: "NODE_UNSUPPORTED", message: "Catalyst requires Node.js 24 or newer.", version, hint: "Select Node.js >=24 before installing or starting Catalyst." });
  const ffmpeg = getFfmpegPath(env);
  const result = await run(ffmpeg, ["-version"], 5e3);
  checks.push(result.ok && /^ffmpeg version\s/i.test(result.stdout) ? { id: "ffmpeg", status: "ok", code: "FFMPEG_AVAILABLE", message: "FFmpeg can be executed.", executable: ffmpeg, version: firstLine(result.stdout) } : { id: "ffmpeg", status: "error", code: "FFMPEG_UNAVAILABLE", message: "The selected FFmpeg executable did not respond with a version.", executable: ffmpeg, hint: "Check PATH, FFMPEG_PATH, file permissions and the executable's platform/architecture." });
  try {
    const downloader = inspectDownloader(env);
    if (downloader.prefixArgs.length) {
      const python = await run(downloader.command, ["--version"], 5e3);
      const parts = /^Python\s+(\d+)\.(\d+)(?:\.(\d+))?/i.exec(python.stdout.trim());
      const supported = Boolean(python.ok && parts && (Number(parts[1]) > 3 || Number(parts[1]) === 3 && Number(parts[2]) >= 10));
      checks.push(supported ? { id: "python", status: "ok", code: "PYTHON_SUPPORTED", message: "The explicitly selected Python meets the downloader minimum.", executable: downloader.command, version: parts[0] } : { id: "python", status: "error", code: "PYTHON_UNSUPPORTED", message: "The explicitly selected downloader runner is not an available Python >=3.10.", executable: downloader.command, hint: "Set YTDLP_PYTHON to a supported Python interpreter, or omit it for a standalone yt-dlp executable." });
    }
    const result2 = await run(downloader.command, [...downloader.prefixArgs, "--ignore-config", "--version"], 5e3);
    const downloaderVersion = firstLine(result2.stdout);
    checks.push(result2.ok && /^\d{4}\.\d{2}\.\d{2}(?:[.\w+-]*)?$/.test(downloaderVersion) ? { id: "yt_dlp", status: "ok", code: "YTDLP_AVAILABLE", message: "yt-dlp can be executed with the selected runtime.", executable: downloader.command, version: downloaderVersion } : { id: "yt_dlp", status: "error", code: "YTDLP_UNAVAILABLE", message: "The selected yt-dlp executable or Python runner did not respond with a version.", executable: downloader.command, hint: "Set YTDLP_PATH to yt-dlp. For a Python launcher/archive, set YTDLP_PYTHON to Python >=3.10; system Python may be too old." });
    checks.push(await detectEjs(downloader.command, downloader.prefixArgs, run));
  } catch {
    checks.push({ id: "yt_dlp", status: "error", code: "YTDLP_MISSING", message: "The bundled downloader could not be located.", hint: "Run npm ci, or set YTDLP_PATH and, when needed, YTDLP_PYTHON." });
    checks.push({ id: "ejs", status: "warning", code: "EJS_UNCONFIRMED", message: "EJS could not be checked because no downloader was found." });
  }
  const provider = (env.CODEX_VIDEO_PROVIDER ?? "stepfun").trim().toLowerCase();
  if (!["stepfun", "gemini", "custom"].includes(provider)) {
    checks.push({ id: "provider", status: "error", code: "PROVIDER_UNSUPPORTED", message: "CODEX_VIDEO_PROVIDER must be gemini, stepfun or custom.", hint: "Choose a supported provider in the environment or .env file." });
  } else if (provider === "custom") {
    let problem;
    try {
      configuredCustomBaseUrl(env);
      if (env.CATALYST_DFSC_PLUGIN === "1") {
        if (!env.CUSTOM_VIDEO_MODEL?.trim() && !env.CUSTOM_ASR_MODEL?.trim())
          problem = "Configure at least one Custom reader or ASR model for the independent capabilities.";
      } else {
        if (!env.CUSTOM_VIDEO_MODEL?.trim()) problem = "CUSTOM_VIDEO_MODEL is required for the custom provider.";
        else if (!env.CUSTOM_ASR_MODEL?.trim()) problem = "CUSTOM_ASR_MODEL is required for the custom provider.";
      }
    } catch (error) {
      problem = error instanceof Error ? error.message : "The custom provider configuration is invalid.";
    }
    checks.push(problem ? { id: "provider", status: "error", code: "PROVIDER_CONFIG_INVALID", message: problem, hint: "Set CUSTOM_BASE_URL, CUSTOM_VIDEO_MODEL and CUSTOM_ASR_MODEL; CUSTOM_API_KEY is optional for local services." } : { id: "provider", status: "ok", code: "PROVIDER_CONFIGURED", message: "custom provider settings are configured; API access and balance were not tested." });
  } else {
    const present = configured(provider === "stepfun" ? env.STEPFUN_API_KEY : env.GEMINI_API_KEY);
    checks.push(present ? { id: "provider", status: "ok", code: "PROVIDER_CONFIGURED", message: `${provider} credentials are configured; API access and balance were not tested.` } : { id: "provider", status: "error", code: "PROVIDER_CREDENTIAL_MISSING", message: `${provider} credentials are not configured.`, hint: `Set ${provider === "stepfun" ? "STEPFUN_API_KEY" : "GEMINI_API_KEY"} in the environment or local .env; keep credentials out of client configuration files.` });
  }
  return { schema_version: "1.0", ok: !checks.some((check) => check.status === "error"), checks, scope: "Local dependency/version checks and credential presence only. No browser cookies, platform requests or provider requests are used." };
}
var invokedPath = process.argv[1];
if (invokedPath && import.meta.url === pathToFileURL(path3.resolve(invokedPath)).href) {
  await import("../config-AAL35EPD.js");
  doctor().then((report) => {
    process.stdout.write(`${JSON.stringify(report, null, 2)}
`);
    process.exitCode = report.ok ? 0 : 1;
  }).catch(() => {
    process.stderr.write("Catalyst doctor could not complete its local checks.\n");
    process.exitCode = 1;
  });
}

// src/setup/platform-auth.ts
import { randomUUID as randomUUID2 } from "node:crypto";
import { promises as fs } from "node:fs";
import { homedir as homedir2, userInfo } from "node:os";
import path4 from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright-core";
var PLATFORMS = {
  bilibili: { prefix: "BILIBILI", site: "bilibili.com", login: "https://passport.bilibili.com/login", check: "https://api.bilibili.com/x/web-interface/nav", session: "SESSDATA" },
  xiaohongshu: { prefix: "XIAOHONGSHU", site: "xiaohongshu.com", login: "https://www.xiaohongshu.com/login", check: "https://edith.xiaohongshu.com/api/sns/web/v2/user/me", session: "web_session" }
};
function userHome() {
  try {
    return userInfo().homedir || homedir2();
  } catch {
    return homedir2();
  }
}
function windowsBrowserCandidates(env, home, preferred) {
  const root = env.SystemRoot ? path4.win32.dirname(env.SystemRoot) : "C:\\";
  const programFiles = [env.ProgramFiles, env["ProgramFiles(x86)"], path4.win32.join(root, "Program Files"), path4.win32.join(root, "Program Files (x86)")].filter((value) => Boolean(value));
  const localAppData = env.LOCALAPPDATA || path4.win32.join(home, "AppData", "Local");
  const chrome = [
    ...programFiles.map((directory) => path4.win32.join(directory, "Google", "Chrome", "Application", "chrome.exe")),
    path4.win32.join(localAppData, "Google", "Chrome", "Application", "chrome.exe")
  ];
  const edge = [
    ...programFiles.map((directory) => path4.win32.join(directory, "Microsoft", "Edge", "Application", "msedge.exe")),
    path4.win32.join(localAppData, "Microsoft", "Edge", "Application", "msedge.exe")
  ];
  return [...new Set(preferred === "msedge" ? [...edge, ...chrome] : [...chrome, ...edge])];
}
function loginBrowserEnvironment(env, home) {
  if (process.platform !== "win32") return env;
  return {
    ...env,
    HOME: home,
    USERPROFILE: home,
    LOCALAPPDATA: env.LOCALAPPDATA || path4.win32.join(home, "AppData", "Local"),
    APPDATA: env.APPDATA || path4.win32.join(home, "AppData", "Roaming")
  };
}
async function openWindow(platform, preferred, signal) {
  const target = PLATFORMS[platform];
  const home = userHome();
  const launchEnvironment = loginBrowserEnvironment(process.env, home);
  const candidates = process.platform === "win32" ? await Promise.all(windowsBrowserCandidates(process.env, home, preferred).map(async (executablePath) => ({
    executablePath,
    available: await fs.access(executablePath).then(() => true, () => false)
  }))) : [];
  let browser;
  for (const candidate of candidates) {
    signal.throwIfAborted();
    if (!candidate.available) continue;
    try {
      browser = await chromium.launch({ executablePath: candidate.executablePath, headless: false, timeout: 8e3, env: launchEnvironment });
      break;
    } catch {
    }
  }
  if (!browser) {
    for (const channel of /* @__PURE__ */ new Set([preferred || "chrome", "chrome", "msedge"])) {
      signal.throwIfAborted();
      try {
        browser = await chromium.launch({
          channel,
          headless: false,
          timeout: 8e3,
          ...process.platform === "win32" ? { env: launchEnvironment } : {}
        });
        break;
      } catch {
      }
    }
  }
  if (!browser) throw new Error("No supported local browser.");
  const close = () => browser.close().catch(() => void 0);
  const onAbort = () => {
    void close();
  };
  signal.addEventListener("abort", onAbort, { once: true });
  try {
    signal.throwIfAborted();
    const context = await browser.newContext({ viewport: null, locale: "zh-CN", acceptDownloads: false });
    const page = await context.newPage();
    await page.goto(target.login, { waitUntil: "domcontentloaded", timeout: 15e3 });
    return {
      cookies: async () => (await context.cookies()).filter((cookie) => !cookie.partitionKey),
      async verify() {
        const response = await context.request.get(target.check, { maxRedirects: 0, timeout: 5e3 });
        try {
          return response.ok() ? await response.json() : null;
        } finally {
          await response.dispose();
        }
      },
      async close() {
        signal.removeEventListener("abort", onAbort);
        await close();
      }
    };
  } catch (error) {
    signal.removeEventListener("abort", onAbort);
    await close();
    throw error;
  }
}
function confirmedLogin(platform, payload) {
  const response = payload;
  return platform === "bilibili" ? response?.code === 0 && response.data?.isLogin === true : response?.code === 0 && response.success !== false && response.data?.guest === false;
}
var PlatformAuthManager = class {
  constructor(envFile, env, options = {}) {
    this.env = env;
    this.options = options;
    this.configuration = options.configuration ?? envConfiguration(envFile, env);
  }
  env;
  options;
  active;
  closed = false;
  outcomes = {};
  configuration;
  async start(platform) {
    if (this.closed || this.active) throw new SetupError(409, "\u8BF7\u7B49\u5F53\u524D\u767B\u5F55\u64CD\u4F5C\u7ED3\u675F\uFF0C\u6216\u5148\u53D6\u6D88\u3002");
    const attempt = { platform, controller: new AbortController(), finished: Promise.resolve() };
    this.active = attempt;
    this.outcomes[platform] = { phase: "waiting" };
    attempt.finished = this.run(attempt);
  }
  async cancel(platform) {
    const attempt = this.active;
    if (!attempt || attempt.platform !== platform || this.outcomes[platform]?.phase !== "waiting") return;
    attempt.controller.abort(new DOMException("Login cancelled.", "AbortError"));
    await attempt.finished;
  }
  async run({ platform, controller }) {
    const deadline = AbortSignal.timeout(this.options.timeoutMs ?? 18e4);
    const signal = AbortSignal.any([controller.signal, deadline]);
    const target = PLATFORMS[platform];
    const readCookies = async (window2) => (await window2.cookies()).filter((cookie) => {
      const domain = cookie.domain.replace(/^\./, "").toLowerCase();
      return (domain === target.site || domain.endsWith("." + target.site)) && (cookie.expires <= 0 || cookie.expires > Date.now() / 1e3);
    });
    const sessionValues = (cookies) => cookies.filter((cookie) => cookie.name === target.session && cookie.value).map((cookie) => cookie.value);
    let window;
    try {
      const baseline = await this.configuration.read();
      if (this.env[`${target.prefix}_COOKIES_FILE`] !== void 0) throw new Error("Host cookie file override.");
      const preferred = this.options.configuration ? void 0 : (await this.configuration.environment()).CATALYST_LOGIN_BROWSER?.trim();
      window = await (this.options.open ?? openWindow)(platform, preferred, signal);
      while (!signal.aborted) {
        const candidates = sessionValues(await readCookies(window));
        if (candidates.length && confirmedLogin(platform, await window.verify().catch(() => null))) {
          const cookies = await readCookies(window);
          const verified = sessionValues(cookies);
          if (verified.length === 1 && candidates.length === 1 && candidates[0] === verified[0]) {
            signal.throwIfAborted();
            this.outcomes[platform] = { phase: "saving" };
            const change = await this.persist(platform, cookies, { ...baseline.values, ...this.env });
            this.outcomes[platform] = { phase: "saved", change };
            return;
          }
        }
        await delay(this.options.intervalMs ?? 4e3, void 0, { signal });
      }
      signal.throwIfAborted();
    } catch {
      const saving = this.outcomes[platform]?.phase === "saving";
      this.outcomes[platform] = { phase: !saving && controller.signal.aborted ? "cancelled" : !saving && deadline.aborted ? "expired" : "error" };
    } finally {
      await window?.close().catch(() => void 0);
      this.active = void 0;
    }
  }
  async persist(platform, cookies, baseline) {
    const prefix = PLATFORMS[platform].prefix;
    const directory = path4.join(this.options.directory ?? path4.join(homedir2(), ".catalyst", "auth"), "cookies");
    await fs.mkdir(directory, { recursive: true, mode: 448 });
    const filename = path4.join(directory, `${platform}.cookies.txt`);
    const temporary = path4.join(directory, `.${platform}.${randomUUID2()}.tmp`);
    const stat = await fs.lstat(filename).catch((error) => error.code === "ENOENT" ? void 0 : Promise.reject(error));
    if (stat && (!stat.isFile() || stat.size > 1024 * 1024)) throw new Error("Invalid managed cookie file.");
    const previous = stat ? await fs.readFile(filename) : void 0;
    const fields3 = { [`${prefix}_COOKIES_FILE`]: filename, [`${prefix}_COOKIES_FROM_BROWSER`]: "" };
    let replaced = false;
    try {
      const content = serializeNetscapeCookies(cookies);
      if (Buffer.byteLength(content) > 1024 * 1024) throw new Error("Cookie file too large.");
      await fs.writeFile(temporary, content, { flag: "wx", mode: 384 });
      const { revision: fromRevision, values } = await this.configuration.read();
      if (Object.keys(fields3).some((key) => (baseline[key] ?? "") !== (this.env[key] ?? values[key]))) throw new Error("Cookie settings changed.");
      await fs.rename(temporary, filename);
      replaced = true;
      const revision = await this.configuration.save(fromRevision, fields3);
      return { fromRevision, revision, values: fields3 };
    } catch (error) {
      if (replaced) {
        if (previous === void 0) await fs.rm(filename, { force: true });
        else {
          await fs.writeFile(temporary, previous, { flag: "wx", mode: 384 });
          await fs.rename(temporary, filename);
        }
      }
      throw error;
    } finally {
      await fs.rm(temporary, { force: true }).catch(() => void 0);
    }
  }
  async status() {
    const { values } = await this.configuration.read();
    const config = { ...values, ...this.env };
    const status = (platform) => {
      const prefix = PLATFORMS[platform].prefix;
      const source = config[`${prefix}_COOKIES_FILE`]?.trim() ? "file" : config[`${prefix}_COOKIES_FROM_BROWSER`]?.trim() ? "browser" : null;
      const outcome = this.outcomes[platform];
      const fileKey = `${prefix}_COOKIES_FILE`;
      if (outcome?.change && config[fileKey] !== outcome.change.values[fileKey]) {
        return { source, phase: "idle" };
      }
      return { source, phase: "idle", ...outcome };
    };
    return { bilibili: status("bilibili"), xiaohongshu: status("xiaohongshu") };
  }
  async close() {
    this.closed = true;
    const attempt = this.active;
    if (!attempt) return;
    await this.cancel(attempt.platform);
    await attempt.finished;
  }
};

// src/setup/server.ts
var LIMIT = 64 * 1024;
var staticFiles = {
  "index.html": "text/html; charset=utf-8",
  "app.js": "text/javascript; charset=utf-8",
  "dfsc-host.js": "text/javascript; charset=utf-8",
  "dfsc-frontend.mjs": "text/javascript; charset=utf-8",
  "style.css": "text/css; charset=utf-8",
  "icons/gemini.png": "image/png",
  "icons/stepfun.png": "image/png",
  "icons/dfsc.png": "image/png",
  "icons/catalyst.png": "image/png",
  "icons/bilibili.png": "image/png",
  "icons/xiaohongshu.png": "image/png",
  "icons/custom.svg": "image/svg+xml",
  "icons/codex.png": "image/png",
  "icons/claude-code.png": "image/png"
};
var guarded = /* @__PURE__ */ new Set(["/api/config", "/api/doctor", "/api/hosts", "/api/reload", "/api/platform-auth"]);
function json(res, status, value) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" }).end(JSON.stringify(value));
}
async function requestJson(req) {
  if (req.headers["content-type"] !== "application/json") throw new SetupError(415, "Send JSON.");
  if (Number(req.headers["content-length"]) > LIMIT) throw new SetupError(413, "Request is too large.");
  let total = 0;
  const buffers = [];
  for await (const chunk of req) {
    total += chunk.length;
    if (total <= LIMIT) buffers.push(chunk);
  }
  if (total > LIMIT) throw new SetupError(413, "Request is too large.");
  let value;
  try {
    value = JSON.parse(Buffer.concat(buffers).toString("utf8"));
  } catch {
    throw new SetupError(400, "Send valid JSON.");
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new SetupError(400, "Send a JSON object.");
  return value;
}
async function startSetup(options) {
  const { envFile, node, entry, env, runHost, assets, diagnose = doctor, dfsc } = options;
  const configuration = dfsc?.configuration ?? envConfiguration(envFile, env);
  const reloadFile = options.reloadFile ?? catalystReloadFile({ ...env, DOTENV_CONFIG_PATH: envFile });
  const token2 = randomBytes2(32).toString("hex");
  const launch = launchConfig(node, entry, envFile);
  const hostTimeouts = { startupTimeoutSec: HOST_STARTUP_TIMEOUT_SEC, toolTimeoutSec: HOST_TOOL_TIMEOUT_SEC };
  const platformAuth = options.platformAuth ?? new PlatformAuthManager(envFile, env, dfsc ? { directory: dfsc.profile, configuration } : void 0);
  const files = new Map(await Promise.all(Object.entries(staticFiles).map(async ([name, type]) => {
    const data = await readFile3(new URL(name, assets));
    const html = name === "index.html";
    const body = html ? data.toString("utf8").replace("__SETUP_TOKEN__", dfsc ? "" : token2).replace("__SETUP_MODE__", dfsc ? "dfsc" : "local") : data;
    return [html ? "/" : "/" + name, { type, body }];
  })));
  let authority = "";
  let editing = false;
  let registering = false;
  let diagnosing = false;
  const hostStatus = async (host) => {
    try {
      return await readHostStatus(host, launch, runHost, env);
    } catch (error) {
      return { configured: false, entryMatches: false, startupTimeoutSec: null, toolTimeoutSec: null, needsRepair: false, message: error instanceof Error ? error.message : "Host status is unavailable." };
    }
  };
  const configPayload = async () => ({
    ...await configuration.read(),
    ...dfsc ? {} : { envFile, launch, hostTimeouts },
    platformAuth: await platformAuth.status()
  });
  async function route(req, res) {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("Content-Security-Policy", "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'");
    const origin = "http://" + authority;
    if (req.headers.host !== authority || req.headers.origin !== void 0 && req.headers.origin !== origin || req.headers["sec-fetch-site"] === "cross-site") throw new SetupError(403, "Open the local setup URL printed in your terminal.");
    const url = req.url ?? "";
    if (dfsc && req.method === "POST" && url === issuePath) {
      json(res, 200, dfsc.tickets.issue(req, await requestJson(req)));
      return;
    }
    if (dfsc && req.method === "POST" && url === redeemPath && req.headers.origin === origin) {
      json(res, 200, dfsc.tickets.redeem(await requestJson(req)));
      return;
    }
    const asset = files.get(url);
    if (req.method === "GET" && asset !== void 0) {
      res.writeHead(200, { "Content-Type": asset.type }).end(asset.body);
      return;
    }
    if (!guarded.has(url) || dfsc && (url === "/api/hosts" || url === "/api/reload")) throw new SetupError(404, "Not found.");
    const credential = req.headers["x-catalyst-setup"];
    if ((dfsc ? !dfsc.tickets.permits(credential) : credential !== token2) || req.method !== "GET" && req.headers.origin !== origin) {
      throw new SetupError(403, "Reload the local setup page.");
    }
    if (url === "/api/config" && req.method === "GET") {
      json(res, 200, await configPayload());
      return;
    }
    if (url === "/api/hosts" && req.method === "GET") {
      const [codex, claude] = await Promise.all([hostStatus("codex"), hostStatus("claude")]);
      json(res, 200, { codex, claude });
      return;
    }
    if (url === "/api/platform-auth" && req.method === "GET") {
      json(res, 200, await platformAuth.status());
      return;
    }
    if (req.method === "POST") {
      const body = await requestJson(req);
      if (url === "/api/config") {
        if (editing) throw new SetupError(409, "Another save is running. Reload the page.");
        editing = true;
        try {
          await configuration.save(body.revision, body.values);
          json(res, 200, await configPayload());
        } finally {
          editing = false;
        }
        return;
      }
      if (url === "/api/doctor") {
        if (diagnosing) throw new SetupError(409, "A local check is already running.");
        diagnosing = true;
        try {
          json(res, 200, await diagnose({ env: await configuration.environment() }));
        } finally {
          diagnosing = false;
        }
        return;
      }
      if (url === "/api/hosts") {
        if (registering) throw new SetupError(409, "A host registration is already running.");
        registering = true;
        try {
          await requireEntry(entry);
          const result = await registerHost(body.host, launch, runHost, { repair: body.repair === true, env });
          json(res, 200, result);
        } finally {
          registering = false;
        }
        return;
      }
      if (url === "/api/platform-auth") {
        const platform = body.platform;
        if (platform !== "bilibili" && platform !== "xiaohongshu") throw new SetupError(400, "\u8BF7\u9009\u62E9 B \u7AD9\u6216\u5C0F\u7EA2\u4E66\u3002");
        if (body.action === "start") await platformAuth.start(platform);
        else if (body.action === "cancel") await platformAuth.cancel(platform);
        else throw new SetupError(400, "\u8BF7\u9009\u62E9\u5F00\u59CB\u6216\u53D6\u6D88\u767B\u5F55\u3002");
        json(res, body.action === "start" ? 202 : 200, await platformAuth.status());
        return;
      }
      if (url === "/api/reload") {
        await requireEntry(entry);
        await requestConfigReload(reloadFile);
        json(res, 200, { status: "requested" });
        return;
      }
    }
    throw new SetupError(405, "Method not allowed.");
  }
  const server = createServer({ requestTimeout: 15e3, headersTimeout: 1e4 }, (req, res) => {
    void route(req, res).catch((error) => {
      if (!res.headersSent) json(res, error instanceof SetupError ? error.status : 500, {
        error: error instanceof SetupError ? error.message : "The operation could not finish. Check local file and executable permissions."
      });
    });
  });
  server.on("close", () => {
    void platformAuth.close();
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(dfsc?.port ?? 0, "127.0.0.1", () => {
      server.off("error", reject);
      resolve();
    });
  });
  authority = "127.0.0.1:" + server.address().port;
  return { url: "http://" + authority, server, close: async () => {
    server.close();
    server.closeAllConnections();
    await platformAuth.close();
  } };
}

// src/setup/dfsc.ts
var fields2 = {
  CODEX_VIDEO_PROVIDER: "provider",
  STEPFUN_BASE_URL: "stepfun_base_url",
  STEPFUN_VIDEO_MODEL: "stepfun_video_model",
  STEPFUN_ASR_MODEL: "stepfun_asr_model",
  GEMINI_VIDEO_MODEL: "gemini_video_model",
  CUSTOM_BASE_URL: "custom_base_url",
  CUSTOM_VIDEO_MODEL: "custom_video_model",
  CUSTOM_ASR_MODEL: "custom_asr_model",
  BILIBILI_COOKIES_FILE: "bilibili_cookies_file",
  XIAOHONGSHU_COOKIES_FILE: "xiaohongshu_cookies_file"
};
var keyFields = {
  STEPFUN_API_KEY: "stepfun_api_key",
  GEMINI_API_KEY: "gemini_api_key",
  CUSTOM_API_KEY: "custom_api_key"
};
var object = (value) => Boolean(value && typeof value === "object" && !Array.isArray(value));
function dfscConfiguration(request, environment, options = {}) {
  let queue = Promise.resolve(void 0);
  const run = (body) => {
    const next = queue.then(() => request(body));
    queue = next.catch(() => void 0);
    return next;
  };
  return {
    async read() {
      const data = await run();
      return {
        revision: data.routing ? `${data.revision}:${data.routing.revision}` : data.revision,
        overrides: [],
        readOnly: options.readOnly || data.writable === false,
        values: {
          ...Object.fromEntries(Object.entries(fields2).map(([name, id]) => [name, data.values[id] ?? ""])),
          BILIBILI_COOKIES_FROM_BROWSER: "",
          XIAOHONGSHU_COOKIES_FROM_BROWSER: ""
        },
        configured: Object.fromEntries(Object.entries(keyFields).map(([name, id]) => [name, data.hasSecret[id] === true]))
      };
    },
    environment,
    async save(revision, changes) {
      if (typeof revision !== "string" || !object(changes)) throw new SetupError(400, "Send a configuration revision and settings.");
      const current = await run();
      const expected = current.routing ? `${current.revision}:${current.routing.revision}` : current.revision;
      if (expected !== revision || current.writable === false) throw new SetupError(409, "\u63D2\u4EF6\u8BBE\u7F6E\u5DF2\u66F4\u6539\u3002\u8BF7\u5237\u65B0\u540E\u91CD\u65B0\u63D0\u4EA4\u3002");
      const values = {};
      const secrets2 = {};
      for (const [name, value] of Object.entries(changes)) {
        if (typeof value !== "string" || value.length > 4096 || /[\x00-\x1f\x7f]/u.test(value))
          throw new SetupError(422, "Send only supported single-line settings.");
        if (name === "BILIBILI_COOKIES_FROM_BROWSER" || name === "XIAOHONGSHU_COOKIES_FROM_BROWSER") {
          if (value === "") continue;
          throw new SetupError(422, "\u5728 DFSC \u4E2D\u8BF7\u4F7F\u7528\u767B\u5F55\u5361\u7247\u6216\u672C\u673A Cookie \u6587\u4EF6\u3002");
        }
        if (Object.hasOwn(keyFields, name)) {
          if (value.trim()) secrets2[keyFields[name]] = { action: "replace", value: value.trim() };
        } else if (Object.hasOwn(fields2, name)) {
          values[fields2[name]] = value.trim();
        } else throw new SetupError(422, "This field is not editable in the Catalyst WebUI.");
      }
      for (const [id, key, fallback] of [
        ["stepfun_base_url", "stepfun_api_key", "https://api.stepfun.com/v1"],
        ["custom_base_url", "custom_api_key", ""]
      ]) {
        if (!Object.hasOwn(values, id)) continue;
        try {
          const next = values[id] || fallback;
          if (next) normalizeProviderBaseUrl(next, id.toUpperCase(), id === "custom_base_url");
          if ((current.values[id] || fallback) !== next && current.hasSecret[key] && !secrets2[key])
            throw new SetupError(422, "\u5207\u6362\u63A5\u53E3\u5730\u5740\u65F6\u8BF7\u91CD\u65B0\u586B\u5199\u5BF9\u5E94\u7684 API Key\u3002");
        } catch (error) {
          if (error instanceof SetupError) throw error;
          throw new SetupError(422, "\u8BF7\u586B\u5199\u6709\u6548\u7684\u63A5\u53E3\u5730\u5740\u3002");
        }
      }
      const saved = await run({
        revision: current.revision,
        values,
        secrets: secrets2,
        ...current.routing && { selection: current.routing.revision }
      });
      return saved.routing ? `${saved.revision}:${saved.routing.revision}` : saved.revision;
    }
  };
}
function dfscReaderConfiguration(read, environment) {
  return dfscConfiguration(async (body) => {
    if (body !== void 0) throw new SetupError(409, "\u5F53\u524D DFSC \u6258\u7BA1 WebUI \u4E3A\u53EA\u8BFB\u3002\u8BF7\u5728\u63D2\u4EF6\u914D\u7F6E\u4E2D\u4FEE\u6539\u72EC\u7ACB\u6A21\u578B\u3001\u5DE5\u5177\u8DEF\u5F84\u6216\u5E73\u53F0 Cookie\u3002");
    const data = await read();
    const hasSecret = Object.fromEntries(Object.values(keyFields).map((id) => {
      const secret = data.secrets[id];
      return [id, Boolean(secret && typeof secret === "object" && secret.action !== "delete")];
    }));
    return { revision: data.revision, values: data.values, hasSecret };
  }, environment, { readOnly: true });
}
function ipcSettings() {
  let sequence = 0;
  return (body) => new Promise((resolve, reject) => {
    const id = ++sequence;
    const unavailable = () => new SetupError(503, "Catalyst \u63D2\u4EF6\u914D\u7F6E\u4E0D\u53EF\u7528\u3002\u8BF7\u5728 DFSC \u63D2\u4EF6\u4E2D\u5FC3\u68C0\u67E5\u914D\u7F6E\u3002");
    const finish = (error, data) => {
      clearTimeout(timeout);
      process.off("message", respond);
      process.off("disconnect", disconnected);
      if (error) reject(error);
      else resolve(data);
    };
    const respond = (message) => {
      if (!object(message) || message.type !== "dfsc-webui-settings-result" || message.id !== id) return;
      if (message.error === "stale-configuration") finish(new SetupError(409, "\u63D2\u4EF6\u8BBE\u7F6E\u5DF2\u66F4\u6539\u3002\u8BF7\u5237\u65B0\u540E\u91CD\u65B0\u63D0\u4EA4\u3002"));
      else if (message.error === "host-selection-incomplete")
        finish(new SetupError(409, "\u72EC\u7ACB\u8BBE\u7F6E\u5DF2\u4FDD\u5B58\uFF0C\u4F46\u6A21\u578B\u6765\u6E90\u672A\u66F4\u65B0\u3002\u8BF7\u5728 DFSC \u63D2\u4EF6\u4E2D\u5FC3\u6838\u5BF9\u5E76\u91CD\u65B0\u4FDD\u5B58\u6765\u6E90\u3002"));
      else if (message.error === "invalid-configuration") finish(new SetupError(422, "\u914D\u7F6E\u65E0\u6548\u3002\u8BF7\u68C0\u67E5\u5DF2\u586B\u5199\u7684\u5B57\u6BB5\u3002"));
      else if (object(message.data) && typeof message.data.revision === "string" && object(message.data.values) && object(message.data.hasSecret)) finish(void 0, message.data);
      else finish(unavailable());
    };
    const disconnected = () => finish(unavailable());
    const timeout = setTimeout(disconnected, 5e3);
    process.on("message", respond);
    process.once("disconnect", disconnected);
    if (!process.connected) {
      disconnected();
      return;
    }
    process.send?.(
      { type: "dfsc-webui-settings", id, ...body === void 0 ? {} : { body } },
      (error) => {
        if (error) disconnected();
      }
    );
  });
}
function startDfscSetup(options) {
  const { port, profile, instance, key, entry, environment } = options;
  const assets = new URL("../../web/setup/", import.meta.url);
  return startSetup({
    envFile: "",
    node: process.execPath,
    entry,
    env: {},
    assets,
    runHost: async () => {
      throw new SetupError(404, "Not found.");
    },
    dfsc: {
      port,
      profile,
      tickets: new DfscTickets(instance, port, key),
      configuration: options.configuration ?? dfscConfiguration(ipcSettings(), environment)
    }
  });
}
export {
  dfscConfiguration,
  dfscReaderConfiguration,
  startDfscSetup
};
