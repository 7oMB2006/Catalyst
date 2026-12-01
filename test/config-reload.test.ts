import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promises as fs } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { applyConfigReload, requestConfigReload } from "../src/config-reload.js";

const run = promisify(execFile);

test("config reload updates file-managed settings, removes deleted keys and preserves host overrides", async () => {
  const directory = await fs.mkdtemp(path.join(tmpdir(), "catalyst-config-reload-"));
  const envFile = path.join(directory, ".env");
  const reloadFile = path.join(directory, ".env.catalyst-reload.json");
  const env: NodeJS.ProcessEnv = { DOTENV_CONFIG_PATH: envFile, CATALYST_RELOAD_FILE: reloadFile, STEPFUN_VIDEO_MODEL: "host-model" };
  const hostEnv: NodeJS.ProcessEnv = { STEPFUN_VIDEO_MODEL: "host-model" };
  try {
    await fs.writeFile(envFile, "STEPFUN_VIDEO_MODEL=file-one\nCUSTOM_VIDEO_MODEL=reader-one\n");
    assert.equal(await applyConfigReload({ envFile, reloadFile, env, hostEnv }), false);
    await requestConfigReload(reloadFile);
    assert.equal(await applyConfigReload({ envFile, reloadFile, env, hostEnv }), true);
    assert.equal(env.STEPFUN_VIDEO_MODEL, "host-model");
    assert.equal(env.CUSTOM_VIDEO_MODEL, "reader-one");
    assert.equal(await applyConfigReload({ envFile, reloadFile, env, hostEnv }), false);

    await fs.writeFile(envFile, "STEPFUN_VIDEO_MODEL=file-two\n");
    await requestConfigReload(reloadFile);
    assert.equal(await applyConfigReload({ envFile, reloadFile, env, hostEnv }), true);
    assert.equal(env.STEPFUN_VIDEO_MODEL, "host-model");
    assert.equal(env.CUSTOM_VIDEO_MODEL, undefined);

    const request = await fs.readFile(reloadFile, "utf8");
    assert.match(request, /"nonce":"[0-9a-f-]{36}"/);
    assert.doesNotMatch(request, /file-one|file-two|reader-one|host-model/);
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
});

test("config reload ignores malformed requests and leaves the environment unchanged", async () => {
  const directory = await fs.mkdtemp(path.join(tmpdir(), "catalyst-config-reload-invalid-"));
  const envFile = path.join(directory, ".env");
  const reloadFile = path.join(directory, ".env.catalyst-reload.json");
  const env: NodeJS.ProcessEnv = { DOTENV_CONFIG_PATH: envFile, CATALYST_RELOAD_FILE: reloadFile, CUSTOM_VIDEO_MODEL: "before" };
  try {
    await fs.writeFile(envFile, "CUSTOM_VIDEO_MODEL=after\n");
    await fs.writeFile(reloadFile, "not-json");
    assert.equal(await applyConfigReload({ envFile, reloadFile, env, hostEnv: {} }), false);
    assert.equal(env.CUSTOM_VIDEO_MODEL, "before");
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
});

test("a live watcher applies a requested reload without restarting the process", async () => {
  const directory = await fs.mkdtemp(path.join(tmpdir(), "catalyst-config-reload-watch-"));
  const envFile = path.join(directory, ".env");
  const reloadFile = path.join(directory, ".env.catalyst-reload.json");
  const script = path.join(directory, "watch.mjs");
  const moduleUrl = pathToFileURL(path.resolve("src/config-reload.ts")).href;
  await fs.writeFile(envFile, "CUSTOM_VIDEO_MODEL=before\n");
  await fs.writeFile(script, `import { startConfigReloadWatcher } from ${JSON.stringify(moduleUrl)};startConfigReloadWatcher();const timer=setInterval(()=>{if(process.env.CUSTOM_VIDEO_MODEL==='after'){clearInterval(timer);console.log('applied');process.exit(0);}},25);setTimeout(()=>{console.error('timeout');process.exit(2);},5000);`);
  const env: NodeJS.ProcessEnv = { ...process.env, DOTENV_CONFIG_PATH: envFile, CATALYST_RELOAD_FILE: reloadFile };
  delete env.CUSTOM_VIDEO_MODEL;
  try {
    const pending = run(process.execPath, ["--import", "tsx", script], { env, timeout: 10_000 });
    await new Promise((resolve) => setTimeout(resolve, 750));
    await fs.writeFile(envFile, "CUSTOM_VIDEO_MODEL=after\n");
    await requestConfigReload(reloadFile);
    const result = await pending;
    assert.match(result.stdout, /applied/);
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
});
