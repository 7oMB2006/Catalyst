import { randomBytes } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { readFile } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { envConfiguration, SetupError, type SetupConfiguration } from "./config.js";
import { HOST_STARTUP_TIMEOUT_SEC, HOST_TOOL_TIMEOUT_SEC, launchConfig, readHostStatus, registerHost, requireEntry, type RunHost } from "./hosts.js";
import { doctor } from "../doctor.js";
import { catalystReloadFile, requestConfigReload } from "../config-reload.js";
import { PlatformAuthManager, type PlatformAuthController } from "./platform-auth.js";
import { DfscTickets, issuePath, redeemPath } from "./dfsc-ticket.js";

const LIMIT = 64 * 1024;
const staticFiles = {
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
  "icons/claude-code.png": "image/png",
};
const guarded = new Set(["/api/config", "/api/doctor", "/api/hosts", "/api/reload", "/api/platform-auth"]);

function json(res: ServerResponse, status: number, value: unknown) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" }).end(JSON.stringify(value));
}

async function requestJson(req: IncomingMessage) {
  if (req.headers["content-type"] !== "application/json") throw new SetupError(415, "Send JSON.");
  if (Number(req.headers["content-length"]) > LIMIT) throw new SetupError(413, "Request is too large.");
  let total = 0;
  const buffers: Buffer[] = [];
  // Keep draining oversized requests so the client receives the error response.
  for await (const chunk of req) {
    total += chunk.length;
    if (total <= LIMIT) buffers.push(chunk);
  }
  if (total > LIMIT) throw new SetupError(413, "Request is too large.");
  let value: unknown;
  try { value = JSON.parse(Buffer.concat(buffers).toString("utf8")); }
  catch { throw new SetupError(400, "Send valid JSON."); }
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new SetupError(400, "Send a JSON object.");
  return value as Record<string, unknown>;
}

interface SetupOptions {
  envFile: string;
  node: string;
  entry: string;
  env: NodeJS.ProcessEnv;
  runHost: RunHost;
  assets: URL;
  reloadFile?: string;
  diagnose?: typeof doctor;
  platformAuth?: PlatformAuthController;
  dfsc?: { configuration: SetupConfiguration; port: number; profile: string; tickets: DfscTickets };
}

export async function startSetup(options: SetupOptions) {
  const { envFile, node, entry, env, runHost, assets, diagnose = doctor, dfsc } = options;
  const configuration = dfsc?.configuration ?? envConfiguration(envFile, env);
  const reloadFile = options.reloadFile ?? catalystReloadFile({ ...env, DOTENV_CONFIG_PATH: envFile });
  const token = randomBytes(32).toString("hex");
  const launch = launchConfig(node, entry, envFile);
  const hostTimeouts = { startupTimeoutSec: HOST_STARTUP_TIMEOUT_SEC, toolTimeoutSec: HOST_TOOL_TIMEOUT_SEC };
  const platformAuth = options.platformAuth ?? new PlatformAuthManager(envFile, env, dfsc
    ? { directory: dfsc.profile, configuration } : undefined);
  const files = new Map(await Promise.all(Object.entries(staticFiles).map(async ([name, type]) => {
    const data = await readFile(new URL(name, assets));
    const html = name === "index.html";
    const body = html ? data.toString("utf8").replace("__SETUP_TOKEN__", dfsc ? "" : token)
      .replace("__SETUP_MODE__", dfsc ? "dfsc" : "local") : data;
    return [html ? "/" : "/" + name, { type, body }] as const;
  })));
  let authority = "";
  let editing = false;
  let registering = false;
  let diagnosing = false;
  const hostStatus = async (host: "codex" | "claude") => {
    try { return await readHostStatus(host, launch, runHost, env); }
    catch (error) {
      return { configured: false, entryMatches: false, startupTimeoutSec: null, toolTimeoutSec: null, needsRepair: false, message: error instanceof Error ? error.message : "Host status is unavailable." };
    }
  };
  const configPayload = async () => ({ ...await configuration.read(),
    ...(dfsc ? {} : { envFile, launch, hostTimeouts }), platformAuth: await platformAuth.status() });

  async function route(req: IncomingMessage, res: ServerResponse) {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("Content-Security-Policy", "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'");
    const origin = "http://" + authority;
    if (req.headers.host !== authority || (req.headers.origin !== undefined && req.headers.origin !== origin)
      || req.headers["sec-fetch-site"] === "cross-site") throw new SetupError(403, "Open the local setup URL printed in your terminal.");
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
    if (req.method === "GET" && asset !== undefined) {
      res.writeHead(200, { "Content-Type": asset.type }).end(asset.body);
      return;
    }
    if (!guarded.has(url) || dfsc && (url === "/api/hosts" || url === "/api/reload")) throw new SetupError(404, "Not found.");
    const credential = req.headers["x-catalyst-setup"];
    if ((dfsc ? !dfsc.tickets.permits(credential) : credential !== token) || (req.method !== "GET" && req.headers.origin !== origin)) {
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
        } finally { editing = false; }
        return;
      }
      if (url === "/api/doctor") {
        if (diagnosing) throw new SetupError(409, "A local check is already running.");
        diagnosing = true;
        try { json(res, 200, await diagnose({ env: await configuration.environment() })); }
        finally { diagnosing = false; }
        return;
      }
      if (url === "/api/hosts") {
        if (registering) throw new SetupError(409, "A host registration is already running.");
        registering = true;
        try {
          await requireEntry(entry);
          const result = await registerHost(body.host, launch, runHost, { repair: body.repair === true, env });
          json(res, 200, result);
        } finally { registering = false; }
        return;
      }
      if (url === "/api/platform-auth") {
        const platform = body.platform;
        if (platform !== "bilibili" && platform !== "xiaohongshu") throw new SetupError(400, "请选择 B 站或小红书。");
        if (body.action === "start") await platformAuth.start(platform);
        else if (body.action === "cancel") await platformAuth.cancel(platform);
        else throw new SetupError(400, "请选择开始或取消登录。");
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

  const server = createServer({ requestTimeout: 15_000, headersTimeout: 10_000 }, (req, res) => {
    void route(req, res).catch(error => {
      if (!res.headersSent) json(res, error instanceof SetupError ? error.status : 500, {
        error: error instanceof SetupError ? error.message : "The operation could not finish. Check local file and executable permissions.",
      });
    });
  });
  server.on("close", () => { void platformAuth.close(); });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(dfsc?.port ?? 0, "127.0.0.1", () => { server.off("error", reject); resolve(); });
  });
  authority = "127.0.0.1:" + (server.address() as AddressInfo).port;
  return { url: "http://" + authority, server, close: async () => {
    server.close();
    server.closeAllConnections();
    await platformAuth.close();
  } };
}
