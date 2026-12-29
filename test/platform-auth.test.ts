import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import test from "node:test";
import { parse } from "dotenv";
import { PlatformAuthManager, confirmedLogin, loginBrowserEnvironment, windowsBrowserCandidates } from "../src/setup/platform-auth.js";

async function until(predicate: () => boolean | Promise<boolean>) {
  const deadline = Date.now() + 4_000;
  while (!await predicate()) {
    assert.ok(Date.now() < deadline, "login fixture did not reach its expected state");
    await delay(5);
  }
}
function cookie(domain: string, name: string, value: string) {
  return { domain, name, value, path: "/", expires: -1, httpOnly: true, secure: true };
}

test("Windows browser candidates survive a DFSC-filtered environment", () => {
  const env = { SystemRoot: "D:\\Windows" };
  const home = "C:\\Users\\fixture";
  const candidates = windowsBrowserCandidates(env, home);
  assert.ok(candidates.includes("D:\\Program Files\\Google\\Chrome\\Application\\chrome.exe"));
  assert.ok(candidates.includes("D:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe"));
  assert.ok(candidates.includes("C:\\Users\\fixture\\AppData\\Local\\Google\\Chrome\\Application\\chrome.exe"));
  assert.equal(new Set(candidates).size, candidates.length);
  assert.equal(windowsBrowserCandidates(env, home, "msedge")[0], "D:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe");
});

test("login browser environment restores user directories without changing the host process", () => {
  const filtered = { SystemRoot: "D:\\Windows", PATH: "fixture-path" };
  const home = "C:\\Users\\fixture";
  if (process.platform === "win32") {
    const environment = loginBrowserEnvironment(filtered, home);
    assert.equal(environment.HOME, home);
    assert.equal(environment.USERPROFILE, home);
    assert.equal(environment.LOCALAPPDATA, "C:\\Users\\fixture\\AppData\\Local");
    assert.equal(environment.APPDATA, "C:\\Users\\fixture\\AppData\\Roaming");
    assert.deepEqual(filtered, { SystemRoot: "D:\\Windows", PATH: "fixture-path" });
  } else assert.equal(loginBrowserEnvironment(filtered, home), filtered);
});

test("platform confirmation rejects guest, expired, malformed and rejected responses", () => {
  assert.ok(confirmedLogin("bilibili", { code: 0, data: { isLogin: true } }));
  assert.ok(confirmedLogin("xiaohongshu", { code: 0, data: { guest: false } }));
  assert.equal(confirmedLogin("bilibili", { code: -101, data: { isLogin: true } }), false);
  for (const response of [null, {}, { code: 0 }, { code: 0, data: { guest: true } }, { code: 0, success: false, data: { guest: false } }]) {
    assert.equal(confirmedLogin("xiaohongshu", response), false);
  }
});

test("one-click login ignores visitor cookies, then auto-saves just the confirmed platform", async () => {
  const dir = await mkdtemp(join(tmpdir(), "catalyst-auth-"));
  const envFile = join(dir, ".env");
  const original = "BILIBILI_COOKIES_FROM_BROWSER=firefox\nXIAOHONGSHU_COOKIES_FROM_BROWSER=chrome\n";
  await writeFile(envFile, original);
  let guest = true, checks = 0, closed = false;
  const manager = new PlatformAuthManager(envFile, {}, { directory: dir, intervalMs: 5, open: async platform => {
    assert.equal(platform, "xiaohongshu");
    return {
      cookies: async () => [cookie(".xiaohongshu.com", "web_session", guest ? "visitor-fixture" : "session-fixture"), cookie(".other.invalid", "secret", "unrelated-fixture")],
      verify: async () => { checks++; return { code: 0, data: { guest } }; },
      close: async () => { closed = true; },
    };
  } });
  try {
    await manager.start("xiaohongshu");
    await until(() => checks > 0);
    await assert.rejects(manager.start("bilibili"), { status: 409 });
    assert.equal((await manager.status()).xiaohongshu.phase, "waiting");
    assert.equal(await readFile(envFile, "utf8"), original);
    guest = false;
    await until(() => closed);
    const config = parse(await readFile(envFile, "utf8"));
    assert.equal(config.BILIBILI_COOKIES_FROM_BROWSER, "firefox");
    assert.equal(config.XIAOHONGSHU_COOKIES_FROM_BROWSER, undefined);
    const retained = await readFile(config.XIAOHONGSHU_COOKIES_FILE, "utf8");
    assert.match(retained, /session-fixture/);
    assert.doesNotMatch(retained, /visitor-fixture|unrelated-fixture/);
    const status = await manager.status();
    assert.equal(status.xiaohongshu.phase, "saved");
    assert.equal(status.bilibili.phase, "idle");
    assert.doesNotMatch(JSON.stringify(status), /session-fixture|unrelated-fixture/);
  } finally { await manager.close(); await rm(dir, { recursive: true, force: true }); }
});

test("cancelling during verification prevents a late confirmation from saving", async () => {
  const dir = await mkdtemp(join(tmpdir(), "catalyst-auth-"));
  const envFile = join(dir, ".env");
  let verifying = false;
  let resolve!: (value: unknown) => void;
  const outcome = new Promise<unknown>(done => { resolve = done; });
  const manager = new PlatformAuthManager(envFile, {}, { directory: dir, intervalMs: 5, open: async () => ({
    cookies: async () => [cookie(".bilibili.com", "SESSDATA", "sample-fixture")],
    verify: () => { verifying = true; return outcome; }, close: async () => {},
  }) });
  try {
    await manager.start("bilibili");
    await until(() => verifying);
    const cancellation = manager.cancel("bilibili");
    resolve({ code: 0, data: { isLogin: true } });
    await cancellation;
    assert.equal((await manager.status()).bilibili.phase, "cancelled");
    await assert.rejects(readFile(envFile), { code: "ENOENT" });
  } finally { resolve(null); await manager.close(); await rm(dir, { recursive: true, force: true }); }
});

test("automatic save cannot overwrite a platform configuration edited while login was open", async () => {
  const dir = await mkdtemp(join(tmpdir(), "catalyst-auth-"));
  const envFile = join(dir, ".env");
  await writeFile(envFile, "BILIBILI_COOKIES_FROM_BROWSER=firefox\n");
  let ready = false, opened = false, closed = false;
  const updated = "BILIBILI_COOKIES_FROM_BROWSER=edge\n";
  const manager = new PlatformAuthManager(envFile, {}, { directory: dir, intervalMs: 5, open: async () => {
    opened = true;
    return {
      cookies: async () => ready ? [cookie(".bilibili.com", "SESSDATA", "sample-fixture")] : [],
      verify: async () => ({ code: 0, data: { isLogin: true } }), close: async () => { closed = true; },
    };
  } });
  try {
    await manager.start("bilibili");
    await until(() => opened);
    await writeFile(envFile, updated);
    ready = true;
    await until(() => closed);
    assert.equal(await readFile(envFile, "utf8"), updated);
    assert.equal((await manager.status()).bilibili.phase, "error");
    await assert.rejects(readFile(join(dir, "cookies", "bilibili.cookies.txt")), { code: "ENOENT" });
  } finally { await manager.close(); await rm(dir, { recursive: true, force: true }); }
});

test("unconfirmed login times out, closes its window and leaves earlier config intact", async () => {
  const dir = await mkdtemp(join(tmpdir(), "catalyst-auth-"));
  const envFile = join(dir, ".env");
  const original = "BILIBILI_COOKIES_FROM_BROWSER=firefox\n";
  await writeFile(envFile, original);
  let closed = false;
  const manager = new PlatformAuthManager(envFile, {}, { directory: dir, timeoutMs: 80, intervalMs: 5, open: async () => ({
    cookies: async () => [], verify: async () => null, close: async () => { closed = true; },
  }) });
  try {
    await manager.start("bilibili");
    await until(() => closed);
    assert.deepEqual((await manager.status()).bilibili, { source: "browser", phase: "expired" });
    assert.equal(await readFile(envFile, "utf8"), original);
  } finally { await manager.close(); await rm(dir, { recursive: true, force: true }); }
});
