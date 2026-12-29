import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { constants as fsConstants, promises as fs } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import test, { before } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { checkDownloader, configurationEnvironment, prepareLaunch, SetupError } from "../plugins/catalyst/server/runtime.mjs";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const plugin = join(root, "plugins", "catalyst");
const values = {
  runtime_directory: root,
  provider: "stepfun",
  stepfun_base_url: "https://api.stepfun.com/v1",
  stepfun_video_model: "step-3.7-flash",
  stepfun_asr_model: "stepaudio-2.5-asr",
  asr_language: "zh",
};

before(async () => {
  try { await fs.access(join(root, "dist", "index.js")); }
  catch {
    const options = { cwd: root, timeout: 120_000, maxBuffer: 1024 * 1024 };
    if (process.env.npm_execpath) {
      await promisify(execFile)(process.execPath, [process.env.npm_execpath, "run", "build"], options);
    } else {
      await promisify(execFile)(process.platform === "win32" ? "npm.cmd" : "npm", ["run", "build"], {
        ...options,
        shell: process.platform === "win32",
      });
    }
  }
});

async function filesBelow(directory) {
  const output = [];
  for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) output.push(...await filesBelow(path));
    else output.push(path);
  }
  return output;
}

async function packageFingerprint(directory) {
  const digest = createHash("sha256");
  async function visit(relative = "") {
    const entries = (await fs.readdir(join(directory, relative), { withFileTypes: true }))
      .sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      const child = relative ? `${relative}/${entry.name}` : entry.name;
      if (entry.isDirectory()) await visit(child);
      else {
        const bytes = await fs.readFile(join(directory, child));
        digest.update(JSON.stringify([child, bytes.length])).update(bytes);
      }
    }
  }
  await visit();
  return digest.digest("hex");
}

test("installation identity survives a stale revoked settings binding", async t => {
  const temporaryDirectory = await fs.mkdtemp(join(tmpdir(), "catalyst-installation-"));
  t.after(() => fs.rm(temporaryDirectory, { recursive: true, force: true }));
  const directory = await fs.realpath(temporaryDirectory);
  const packageDirectory = join(directory, "plugins", "catalyst");
  await fs.mkdir(join(packageDirectory, "runtime"), { recursive: true });
  await fs.writeFile(join(packageDirectory, "step.plugin.json"), JSON.stringify({ id: "catalyst" }));
  await fs.writeFile(join(packageDirectory, "dfsc.plugin.json"), JSON.stringify({
    webui: { auth: "local-ticket-v1", managedEntry: "dist/catalyst-webui.mjs" },
  }));
  await fs.writeFile(join(packageDirectory, "runtime", "fixture.txt"), "fixture");
  const fingerprint = await packageFingerprint(packageDirectory);
  const instance = "b8d16e4f-8274-4b9d-a82f-d9c807881aec";
  await fs.mkdir(join(directory, "desktop-plugins", "bindings"), { recursive: true });
  await fs.writeFile(join(directory, "desktop-plugins", "installations.json"), JSON.stringify({
    version: 1,
    installations: [{ instance, folder: "catalyst", id: "catalyst", state: "installed", fingerprint }],
  }));
  await fs.writeFile(join(directory, "desktop-plugins", "bindings", "catalyst.json"), JSON.stringify({
    version: 1, instance: "f32d19d4-d169-4c30-bce4-b0c78578d143", id: "catalyst", revoked: true,
  }));
  const { ConfigurationReader } = await import("../plugins/catalyst/server/configuration.mjs");
  const reader = new ConfigurationReader(pathToFileURL(packageDirectory + "/"));
  const identity = await reader.installation();
  assert.equal(identity.instance, instance);
  assert.equal(identity.fingerprint, fingerprint);
  assert.equal(identity.webui.auth, "local-ticket-v1");
  await assert.rejects(reader.current({ instance, fingerprint }, { optional: true }));
});

test("Catalyst DFSC resource manifests and package boundaries are valid", async () => {
  const manifest = JSON.parse(await fs.readFile(join(plugin, "step.plugin.json"), "utf8"));
  const presentation = JSON.parse(await fs.readFile(join(plugin, "dfsc.plugin.json"), "utf8"));
  const settings = JSON.parse(await fs.readFile(join(plugin, "dfsc.settings.json"), "utf8"));
  assert.equal(manifest.id, "catalyst");
  assert.equal(manifest.version, "0.1.0-preview.6");
  assert.equal(manifest.mcpServers.research.command, "node");
  assert.deepEqual(manifest.mcpServers.research.args, ["server/start.mjs"]);
  assert.equal(manifest.mcpServers.research.startup_timeout_sec, 120);
  assert.equal(manifest.mcpServers.research.tool_timeout_sec, 1900);
  assert.equal(manifest.mcpServers.research.env.STEPFUN_API_KEY, "DFSC_INDEPENDENT_PLUGIN");
  assert.equal(presentation.schemaVersion, 1);
  assert.deepEqual(presentation.categories, ["research", "audio-video"]);
  assert.equal(presentation.requirements.dfsc, ">=1.0.0 <1.1.0");
  assert.equal(settings.modelConnection, undefined);
  assert.deepEqual(settings.consumer, { kind: "json-file-v1", server: "research" });
  assert.equal(presentation.webui.auth, "local-ticket-v1");
  assert.equal(presentation.webui.settingsFields, undefined);
  assert.deepEqual(presentation.webui.host, { version: 1, bindings: true, permissions: ["account.models", "agent.frontend", "agent.task"] });
  await fs.access(join(plugin, presentation.webui.managedEntry));
  await fs.access(join(plugin, presentation.webui.guide));
  assert.equal(settings.groups.find((group) => group.id === "provider").title, "Catalyst 原生配置 / Catalyst Native MCP Settings");
  assert.equal(settings.groups.flatMap((group) => group.fields).some((field) => field.id === "runtime_directory" && field.required), false);
  await fs.access(join(plugin, "skills", "catalyst-research", "SKILL.md"));
  await fs.access(join(plugin, "commands", "catalyst.md"));
  await fs.access(join(plugin, "server", "start.mjs"));
  await fs.access(join(plugin, "server", "configuration.mjs"));
  const host = JSON.parse(await fs.readFile(join(plugin, "dfsc.host.json"), "utf8"));
  assert.equal(host.consumer.server, settings.consumer.server);
  assert.deepEqual(host.capabilities, ["model.text", "model.image", "model.video", "model.asr"]);
  assert.deepEqual(host.independentCapabilities, host.capabilities);
  assert.equal(host.independentTools, true);
  assert.deepEqual(host.routing.groups[0].required, host.capabilities);
  const packageVersion = JSON.parse(await fs.readFile(join(root, "package.json"), "utf8")).version;
  const runtimeVersion = JSON.parse(await fs.readFile(join(plugin, "runtime", "package.json"), "utf8")).version;
  assert.equal(runtimeVersion, packageVersion);
  assert.deepEqual(await fs.readFile(join(plugin, presentation.webui.managedEntry)), await fs.readFile(join(plugin, "server", "webui.mjs")));
  await fs.access(join(plugin, "runtime", "dist", "index.js"));
  await fs.access(join(plugin, "runtime", "node_modules", "playwright-core", "package.json"));
  await fs.access(join(plugin, "runtime", "web", "setup", "dfsc-frontend.mjs"));
  await fs.access(join(plugin, "runtime", "web", "setup", "dfsc-host.js"));
  const launcher = await fs.readFile(join(plugin, "server", "webui.mjs"), "utf8");
  assert.ok(launcher.includes("dfscReaderConfiguration"));
  assert.ok(launcher.includes("configurationReader.installation()"));
  assert.ok(launcher.includes("readSettings"));
  assert.ok(!launcher.includes("init.settings !== protocol"));
  const { parseHostDeclaration } = await import("../plugins/catalyst/server/host-client/protocol.mjs");
  assert.deepEqual(parseHostDeclaration(host, manifest).capabilities, host.capabilities);

  const icon = await fs.readFile(join(plugin, "icon.png"));
  assert.equal(icon.subarray(1, 4).toString(), "PNG");
  assert.equal(icon.readUInt32BE(16), 512);
  assert.equal(icon.readUInt32BE(20), 512);
  assert.ok(icon.length <= 128 * 1024);
  const files = await filesBelow(plugin);
  assert.ok(files.length > 0 && files.length < 1000);
  let total = 0;
  for (const path of files) {
    const info = await fs.stat(path);
    total += info.size;
    assert.ok(info.size <= 8 * 1024 * 1024, `${path} exceeds the per-file market limit`);
    assert.equal(/(?:^|[/\\])(?:\.git|\.env|test-results)(?:[/\\]|$)/u.test(path), false, path);
    assert.equal(/(?:^|[/\\])web(?:[/\\]|$)/u.test(path) && !/[\\/]runtime[\\/]web[\\/]setup[\\/]/u.test(path), false, path);
    assert.equal(/(?:^|[/\\])node_modules(?:[/\\]|$)/u.test(path) && !/[\\/]runtime[\\/]node_modules[\\/]playwright-core[\\/]/u.test(path), false, path);
  }
  assert.ok(total <= 32 * 1024 * 1024);
});

test("independent settings map to an isolated Catalyst environment", () => {
  const environment = configurationEnvironment({ values, secrets: { stepfun_api_key: "fixture-stepfun-key" } }, {
    PATH: process.env.PATH,
    STEPFUN_API_KEY: "inherited-key",
    CUSTOM_API_KEY: "inherited-custom-key",
    GEMINI_API_KEY: "inherited-gemini-key",
  });
  assert.equal(environment.CODEX_VIDEO_PROVIDER, "stepfun");
  assert.equal(environment.STEPFUN_API_KEY, "fixture-stepfun-key");
  assert.equal(environment.STEPFUN_BASE_URL, "https://api.stepfun.com/v1");
  assert.equal(environment.STEPFUN_VIDEO_MODEL, "step-3.7-flash");
  assert.equal(environment.STEPFUN_ASR_MODEL, "stepaudio-2.5-asr");
  assert.equal(environment.STEPFUN_ASR_LANGUAGE, "zh");
  assert.equal(environment.CUSTOM_API_KEY, undefined);
  assert.equal(environment.GEMINI_API_KEY, undefined);
  assert.equal(environment.DOTENV_CONFIG_PATH, process.platform === "win32" ? "NUL" : "/dev/null");
  assert.equal(environment.CATALYST_DFSC_PLUGIN, "1");

  const gemini = configurationEnvironment({ values: { provider: "gemini", gemini_video_model: "fixture-gemini" }, secrets: { gemini_api_key: "fixture-gemini-key" } });
  assert.equal(gemini.GEMINI_API_KEY, "fixture-gemini-key");
  assert.equal(gemini.GEMINI_VIDEO_MODEL, "fixture-gemini");
  assert.equal(gemini.STEPFUN_API_KEY, undefined);

  const custom = configurationEnvironment({ values: { provider: "custom", custom_base_url: "http://127.0.0.1:1234/v1", custom_video_model: "reader", custom_asr_model: "asr" }, secrets: {} });
  assert.equal(custom.CUSTOM_BASE_URL, "http://127.0.0.1:1234/v1");
  assert.equal(custom.CUSTOM_API_KEY, "");
  assert.equal(custom.CUSTOM_VIDEO_MODEL, "reader");
  assert.equal(custom.CUSTOM_ASR_MODEL, "asr");
  const customTextOnly = configurationEnvironment({
    values: { provider: "custom", custom_base_url: "http://127.0.0.1:1234/v1", custom_video_model: "reader" },
    secrets: {},
  }, {}, { capabilities: ["model.text"] });
  assert.equal(customTextOnly.CUSTOM_VIDEO_MODEL, "reader");
  assert.equal(customTextOnly.CUSTOM_ASR_MODEL, undefined);
  assert.throws(() => configurationEnvironment({ values: { provider: "unknown" }, secrets: {} }), SetupError);
  assert.throws(() => configurationEnvironment({ values: { provider: "gemini", gemini_video_model: "fixture" }, secrets: {} }), SetupError);
});

test("downloader checks distinguish direct executables from Python scripts", async (t) => {
  const calls = [];
  t.mock.method(fs, "access", async (path, mode) => { calls.push([path, mode]); });
  await checkDownloader({ YTDLP_PYTHON: "/fixture/python", YTDLP_PATH: "/fixture/yt-dlp" });
  assert.deepEqual(calls, [
    ["/fixture/python", fsConstants.X_OK],
    ["/fixture/yt-dlp", fsConstants.R_OK],
  ]);
  calls.length = 0;
  await checkDownloader({ YTDLP_PATH: "/fixture/yt-dlp" });
  assert.deepEqual(calls, [["/fixture/yt-dlp", fsConstants.X_OK]]);
});

test("the external Catalyst runtime can be prepared for launch", async () => {
  const launch = await prepareLaunch({ values, secrets: { stepfun_api_key: "fixture-stepfun-key" } });
  assert.equal(launch.runtimeDirectory, await fs.realpath(root));
  assert.equal(launch.entry, join(launch.runtimeDirectory, "dist", "index.js"));
  assert.equal(launch.provider, "stepfun");
  assert.equal(launch.environment.STEPFUN_API_KEY, "fixture-stepfun-key");
  await assert.rejects(prepareLaunch({ values: { runtime_directory: join(tmpdir(), "missing-catalyst-runtime") }, secrets: {} }), SetupError);
});

test("Broker-only launch keeps local runtime and platform settings without exporting independent keys", async () => {
  const cookieFile = join(root, "package.json");
  const launch = await prepareLaunch({
    values: { ...values, bilibili_cookies_file: cookieFile },
    secrets: { stepfun_api_key: "unused-independent-key" },
  }, { PATH: process.env.PATH, STEPFUN_API_KEY: "ignored-parent-key" }, { models: false });
  assert.equal(launch.runtimeDirectory, await fs.realpath(root));
  assert.equal(launch.environment.BILIBILI_COOKIES_FILE, cookieFile);
  assert.equal(launch.environment.STEPFUN_API_KEY, undefined);
  assert.equal(launch.environment.STEPFUN_BASE_URL, undefined);
});

test("the compiled Catalyst MCP initializes and exposes all eleven default tools", { timeout: 20_000 }, async () => {
  const launch = await prepareLaunch({ values, secrets: { stepfun_api_key: "fixture-stepfun-key" } });
  const child = spawn(process.execPath, [launch.entry], { cwd: launch.runtimeDirectory, env: launch.environment, stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
  const lines = createInterface({ input: child.stdout });
  const pending = new Map();
  let stderr = "";
  child.stderr.on("data", (chunk) => { stderr += chunk; });
  lines.on("line", (line) => {
    let message;
    try { message = JSON.parse(line); } catch { return; }
    if (message.id !== undefined) pending.get(message.id)?.(message);
  });
  const request = (id, method, params) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`MCP ${method} timed out: ${stderr}`)); }, 10_000);
    pending.set(id, (message) => { clearTimeout(timer); pending.delete(id); resolve(message); });
    child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
  });
  try {
    const initialized = await request(1, "initialize", { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "catalyst-dfsc-fixture", version: "1.0.0" } });
    assert.equal(initialized.result?.serverInfo?.name, "catalyst-video-research-mcp");
    child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })}\n`);
    const listed = await request(2, "tools/list", {});
    assert.deepEqual(listed.result.tools.map((tool) => tool.name).sort(), [
      "analyze_bilibili_video", "analyze_long_video_url", "analyze_video", "analyze_video_url",
      "analyze_xiaohongshu_note", "delete_research_session", "discover_bilibili_videos",
      "get_research_session", "inspect_video_window", "list_research_sessions", "resume_long_video_research",
    ].sort());
  } finally {
    lines.close();
    child.kill();
    await new Promise((resolve) => child.once("close", resolve));
  }
});
