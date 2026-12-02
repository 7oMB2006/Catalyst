import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { CLAUDE_TOOL_TIMEOUT_MS, HOST_STARTUP_TIMEOUT_SEC, HOST_TOOL_TIMEOUT_SEC, launchConfig, registerHost, type RunHost } from "../src/setup/hosts.js";

test("Codex registration repairs startup and tool timeouts in config.toml", async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "catalyst-codex-timeout-"));
  const codexHome = path.join(directory, ".codex");
  await mkdir(codexHome);
  const configFile = path.join(codexHome, "config.toml");
  await writeFile(configFile, "model = \"fixture\"\n[mcp_servers.catalyst]\ncommand = 'node'\nargs = ['index.js']\n[mcp_servers.other]\ncommand = 'keep'\n");
  const launch = launchConfig(process.execPath, "/test/index.js", "/test/.env");
  const entry = { name: "catalyst", transport: launch, startup_timeout_sec: null, tool_timeout_sec: null };
  const run: RunHost = async (_host, args) => {
    if (args[1] === "get") {
      const config = await readFile(configFile, "utf8");
      const startupTimeoutSec = Number(/startup_timeout_sec = (\d+)/.exec(config)?.[1]) || null;
      const toolTimeoutSec = Number(/tool_timeout_sec = (\d+)/.exec(config)?.[1]) || null;
      return { code: 0, stdout: JSON.stringify({ ...entry, startup_timeout_sec: startupTimeoutSec, tool_timeout_sec: toolTimeoutSec }) };
    }
    return { code: 0, stdout: JSON.stringify([entry]) };
  };
  try {
    const result = await registerHost("codex", launch, run, { env: { CODEX_HOME: codexHome } });
    assert.equal(result.status, "timeout-updated");
    assert.equal(result.startupTimeoutSec, HOST_STARTUP_TIMEOUT_SEC);
    assert.equal(result.toolTimeoutSec, HOST_TOOL_TIMEOUT_SEC);
    const config = await readFile(configFile, "utf8");
    assert.match(config, new RegExp(`startup_timeout_sec = ${HOST_STARTUP_TIMEOUT_SEC}`));
    assert.match(config, new RegExp(`tool_timeout_sec = ${HOST_TOOL_TIMEOUT_SEC}`));
    assert.match(config, /\[mcp_servers\.other\]\ncommand = 'keep'/);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("Claude Code registration reads user config, writes a millisecond timeout and supports explicit repair", async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "catalyst-claude-timeout-"));
  const claudeConfigDir = path.join(directory, "claude");
  await mkdir(claudeConfigDir);
  const configFile = path.join(claudeConfigDir, ".claude.json");
  const launch = launchConfig(process.execPath, "/test/index.js", "/test/.env");
  const commands: string[][] = [];
  const run: RunHost = async (_host, args) => {
    commands.push(args);
    if (args[1] === "add-json") {
      const value = JSON.parse(args[args.length - 1]);
      assert.equal(value.timeout, CLAUDE_TOOL_TIMEOUT_MS);
      await writeFile(configFile, JSON.stringify({ mcpServers: { catalyst: value } }));
      return { code: 0, stdout: "" };
    }
    if (args[1] === "remove") {
      await writeFile(configFile, JSON.stringify({ mcpServers: {} }));
      return { code: 0, stdout: "" };
    }
    throw new Error("Claude status must be read from .claude.json, not CLI JSON probes");
  };
  try {
    const first = await registerHost("claude", launch, run, { env: { CLAUDE_CONFIG_DIR: claudeConfigDir } });
    assert.equal(first.status, "registered");
    assert.equal(first.toolTimeoutSec, HOST_TOOL_TIMEOUT_SEC);
    await writeFile(configFile, JSON.stringify({ mcpServers: { catalyst: { ...launch, timeout: 1000 } } }));
    const repair = await registerHost("claude", launch, run, { repair: true, env: { CLAUDE_CONFIG_DIR: claudeConfigDir } });
    assert.equal(repair.status, "timeout-updated");
    assert.equal(repair.toolTimeoutSec, HOST_TOOL_TIMEOUT_SEC);
    assert.ok(commands.some((args) => args[1] === "remove"));
    assert.ok(commands.every((args) => !args.includes("--json")));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
