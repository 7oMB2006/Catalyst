import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { parse } from "dotenv";
import { startSetup } from "../src/setup/server.js";
import type { RunHost } from "../src/setup/hosts.js";

test("local setup saves shared settings without revealing keys or overwriting newer edits", async () => {
  const dir = await mkdtemp(join(tmpdir(), "catalyst setup "));
  const envFile = join(dir, ".env");
  const reloadFile = join(dir, ".env.catalyst-reload.json");
  const entry = join(dir, "index.js");
  const original = "# Retain this comment\r\nOTHER='untouched # text'\r\nGEMINI_API_KEY=old-private-key\r\n";
  await writeFile(envFile, original);
  await writeFile(entry, "");
  const commands: Parameters<RunHost>[] = [];
  const launch = { type: "stdio", command: process.execPath, args: [entry], env: { DOTENV_CONFIG_PATH: envFile } };
  const claudeConfigDir = join(dir, "claude");
  await mkdir(claudeConfigDir);
  await writeFile(join(claudeConfigDir, ".claude.json"), JSON.stringify({ mcpServers: { catalyst: { ...launch, timeout: 1900000 } } }));
  const { url, server } = await startSetup({
    envFile, entry, node: process.execPath, env: { CLAUDE_CONFIG_DIR: claudeConfigDir }, assets: new URL("../web/setup/", import.meta.url), reloadFile,
    runHost: async (...args) => {
      commands.push(args);
      const host = args[0];
      const configured = host === "codex"
        ? { name: "catalyst", transport: launch, startup_timeout_sec: 120, tool_timeout_sec: 1900 }
        : { name: "catalyst", ...launch, timeout: 1900000 };
      return { code: 0, stdout: JSON.stringify(configured) };
    },
    diagnose: async ({ env } = {}) => ({
      schema_version: "1.0", ok: env?.GEMINI_API_KEY === "old-private-key", checks: [], scope: "fixture",
    }),
  });
  try {
    const pageResponse = await fetch(url);
    const page = await pageResponse.text();
    assert.match(pageResponse.headers.get("content-security-policy") ?? "", /\bimg-src 'self';/);
    for (const name of ["gemini", "stepfun", "codex", "claude-code"]) {
      const icon = "icons/" + name + ".png";
      assert.ok(page.includes('src="./' + icon + '"'));
      const response = await fetch(url + "/" + icon);
      assert.equal(response.status, 200);
      assert.equal(response.headers.get("content-type"), "image/png");
      assert.deepEqual(Buffer.from(await response.arrayBuffer()), await readFile(new URL("../web/setup/" + icon, import.meta.url)));
    }
    assert.ok(page.includes('src="./icons/custom.svg"'));
    for (const name of ["CUSTOM_BASE_URL", "CUSTOM_API_KEY", "CUSTOM_VIDEO_MODEL", "CUSTOM_ASR_MODEL"]) {
      assert.ok(page.includes(`name="${name}"`));
    }
    const geminiFields = page.slice(page.indexOf('id="gemini-fields"'), page.indexOf('id="stepfun-fields"'));
    assert.ok(geminiFields.indexOf("GEMINI_API_KEY") < geminiFields.indexOf("GEMINI_VIDEO_MODEL"));
    const stepfunFields = page.slice(page.indexOf('id="stepfun-fields"'), page.indexOf('id="custom-fields"'));
    let previousField = -1;
    for (const name of ["STEPFUN_BASE_URL", "STEPFUN_API_KEY", "STEPFUN_VIDEO_MODEL", "STEPFUN_ASR_MODEL"]) {
      const position = stepfunFields.indexOf(`name="${name}"`);
      assert.ok(position > previousField, `${name} must follow the connection fields`);
      previousField = position;
    }
    for (const id of ["stepfun-base-presets", "stepfun-video-presets", "stepfun-asr-presets"]) {
      assert.ok(page.includes(`data-preset-toggle="${id}"`));
    }
    const setupScript = await readFile(new URL("../web/setup/app.js", import.meta.url), "utf8");
    for (const preset of ["API 直调", "Step Plan", "step-5-preview", "stepaudio-3-asr-max"]) {
      assert.ok(setupScript.includes(preset));
    }
    assert.ok(setupScript.includes('value: "step-5",'));
    assert.match(setupScript, /value: "step-5",[^\n]*channels: \["api", "step_plan"\]/);
    assert.match(setupScript, /value: "step-5-preview",[^\n]*channels: \["api", "step_plan"\]/);
    assert.ok(page.includes('id="reload"'));
    assert.ok(page.includes('id="reload-status"'));
    assert.ok(setupScript.includes('api("reload"'));
    assert.ok(page.includes('id="host-timeouts"'));
    assert.ok(page.includes('data-host-repair="codex"'));
    assert.ok(setupScript.includes("refreshHostStatuses"));
    const customIcon = await fetch(url + "/icons/custom.svg");
    assert.equal(customIcon.status, 200);
    assert.equal(customIcon.headers.get("content-type"), "image/svg+xml");
    assert.match(await customIcon.text(), /<svg/);
    const token = /content="([a-f0-9]{64})"/.exec(page)?.[1];
    assert.ok(token);
    assert.equal((await fetch(url + "/api/config")).status, 403);
    const api = (route: string, body?: object, overrides = {}) => fetch(url + "/api/" + route, body
      ? { method: "POST", headers: { "content-type": "application/json", "x-catalyst-setup": token, origin: url, ...overrides }, body: JSON.stringify(body) }
      : { headers: { "x-catalyst-setup": token, ...overrides } });
    const first = await api("config");
    const raw = await first.text();
    assert.equal(first.status, 200);
    assert.doesNotMatch(raw, /old-private-key/);
    const { revision, configured, launch, hostTimeouts } = JSON.parse(raw);
    assert.equal(configured.GEMINI_API_KEY, true);
    assert.deepEqual(hostTimeouts, { startupTimeoutSec: 120, toolTimeoutSec: 1900 });

    const settings = { revision, values: { CODEX_VIDEO_PROVIDER: "gemini", GEMINI_VIDEO_MODEL: "fixture-model", GEMINI_API_KEY: "", FFMPEG_PATH: join(dir, "has # space") } };
    assert.equal((await api("config", settings, { origin: "https://outside.invalid" })).status, 403);
    assert.equal((await api("config", settings, { "x-catalyst-setup": "wrong-token" })).status, 403);
    assert.equal(await readFile(envFile, "utf8"), original);
    const response = await api("config", settings);
    assert.equal(response.status, 200);
    const saved = await response.json();
    assert.doesNotMatch(JSON.stringify(saved), /old-private-key/);
    const updated = await readFile(envFile, "utf8");
    assert.ok(updated.startsWith(original));
    assert.deepEqual(parse(updated), {
      ...parse(original), CODEX_VIDEO_PROVIDER: "gemini", GEMINI_VIDEO_MODEL: "fixture-model", FFMPEG_PATH: join(dir, "has # space"),
    });
    assert.equal((await api("config", settings)).status, 409);
    assert.equal(await readFile(envFile, "utf8"), updated);
    assert.equal((await api("config", { revision: saved.revision, values: { CUSTOM_BASE_URL: "ftp://invalid.example/v1" } })).status, 422);
    const customResponse = await api("config", { revision: saved.revision, values: {
      CODEX_VIDEO_PROVIDER: "custom", CUSTOM_BASE_URL: "http://127.0.0.1:1234/v1",
      CUSTOM_VIDEO_MODEL: "fixture-reader", CUSTOM_ASR_MODEL: "fixture-asr", CUSTOM_API_KEY: "custom-private-key",
    } });
    assert.equal(customResponse.status, 200);
    assert.doesNotMatch(await customResponse.text(), /custom-private-key/);
    assert.deepEqual(parse(await readFile(envFile, "utf8")), {
      ...parse(updated), CODEX_VIDEO_PROVIDER: "custom", CUSTOM_BASE_URL: "http://127.0.0.1:1234/v1",
      CUSTOM_VIDEO_MODEL: "fixture-reader", CUSTOM_ASR_MODEL: "fixture-asr", CUSTOM_API_KEY: "custom-private-key",
    });
    assert.equal((await fetch(url + "/api/reload", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })).status, 403);
    const reloadResponse = await api("reload", {});
    assert.equal(reloadResponse.status, 200);
    assert.deepEqual(await reloadResponse.json(), { status: "requested" });
    const reloadRequest = await readFile(reloadFile, "utf8");
    assert.match(reloadRequest, /"nonce":"[0-9a-f-]{36}"/);
    assert.doesNotMatch(reloadRequest, /old-private-key|custom-private-key/);
    assert.equal((await (await api("doctor", {})).json()).ok, true);
    const hostStatuses = await (await api("hosts")).json();
    assert.equal(hostStatuses.codex.configured, true);
    assert.equal(hostStatuses.codex.needsRepair, false);
    assert.equal(hostStatuses.claude.configured, true);
    assert.equal(hostStatuses.claude.needsRepair, false);
    assert.equal((await api("hosts", { host: "other" })).status, 400);
    for (const host of ["codex", "claude"]) {
      assert.equal((await (await api("hosts", { host })).json()).status, "already-registered");
    }
    assert.ok(commands.every(([host, args]) => host === "codex" && args[0] === "mcp" && args[1] === "get"));
    assert.doesNotMatch(JSON.stringify(commands), /old-private-key/);
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
    await rm(dir, { recursive: true, force: true });
  }
});

test("setup refuses a conflicting Codex entry before calling add", async () => {
  const { launchConfig, registerHost } = await import("../src/setup/hosts.js");
  const launch = launchConfig(process.execPath, "/test/index.js", "/test/.env");
  const commands: string[][] = [];
  const run: RunHost = async (_host, args) => {
    commands.push(args);
    return { code: 0, stdout: JSON.stringify([{ name: "catalyst", transport: { ...launch, command: "/other/node" } }]) };
  };
  await assert.rejects(registerHost("codex", launch, run), /already has a different entry/);
  assert.deepEqual(commands, [["mcp", "get", "catalyst", "--json"]]);
});
