import { randomUUID } from "node:crypto";
import { promises as fs } from "node:fs";
import { homedir, userInfo } from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright-core";
import { serializeNetscapeCookies, type StoredCookie } from "../platform-cookies.js";
import { envConfiguration, SetupError, type SetupConfiguration } from "./config.js";

const PLATFORMS = {
  bilibili: { prefix: "BILIBILI", site: "bilibili.com", login: "https://passport.bilibili.com/login", check: "https://api.bilibili.com/x/web-interface/nav", session: "SESSDATA" },
  xiaohongshu: { prefix: "XIAOHONGSHU", site: "xiaohongshu.com", login: "https://www.xiaohongshu.com/login", check: "https://edith.xiaohongshu.com/api/sns/web/v2/user/me", session: "web_session" },
} as const;
export type AuthPlatform = keyof typeof PLATFORMS;
type Phase = "idle" | "waiting" | "saving" | "saved" | "cancelled" | "expired" | "error";
interface ConfigChange { fromRevision: string; revision: string; values: Record<string, string> }
export interface PlatformAuthStatus {
  source: "file" | "browser" | null;
  phase: Phase;
  change?: ConfigChange;
}
export interface PlatformAuthController {
  start(platform: AuthPlatform): Promise<void>;
  cancel(platform: AuthPlatform): Promise<void>;
  status(): Promise<Record<AuthPlatform, PlatformAuthStatus>>;
  close(): Promise<void>;
}
interface LoginWindow {
  cookies(): Promise<StoredCookie[]>;
  verify(): Promise<unknown>;
  close(): Promise<void>;
}
interface AuthOptions {
  directory?: string;
  configuration?: SetupConfiguration;
  open?: (platform: AuthPlatform, channel: string | undefined, signal: AbortSignal) => Promise<LoginWindow>;
  intervalMs?: number;
  timeoutMs?: number;
}
interface Attempt { platform: AuthPlatform; controller: AbortController; finished: Promise<void> }

function userHome(): string {
  try { return userInfo().homedir || homedir(); }
  catch { return homedir(); }
}

export function windowsBrowserCandidates(env: NodeJS.ProcessEnv, home: string, preferred?: string): string[] {
  const root = env.SystemRoot ? path.win32.dirname(env.SystemRoot) : "C:\\";
  const programFiles = [env.ProgramFiles, env["ProgramFiles(x86)"], path.win32.join(root, "Program Files"), path.win32.join(root, "Program Files (x86)")]
    .filter((value): value is string => Boolean(value));
  const localAppData = env.LOCALAPPDATA || path.win32.join(home, "AppData", "Local");
  const chrome = [
    ...programFiles.map(directory => path.win32.join(directory, "Google", "Chrome", "Application", "chrome.exe")),
    path.win32.join(localAppData, "Google", "Chrome", "Application", "chrome.exe"),
  ];
  const edge = [
    ...programFiles.map(directory => path.win32.join(directory, "Microsoft", "Edge", "Application", "msedge.exe")),
    path.win32.join(localAppData, "Microsoft", "Edge", "Application", "msedge.exe"),
  ];
  return [...new Set(preferred === "msedge" ? [...edge, ...chrome] : [...chrome, ...edge])];
}

export function loginBrowserEnvironment(env: NodeJS.ProcessEnv, home: string): NodeJS.ProcessEnv {
  if (process.platform !== "win32") return env;
  return {
    ...env,
    HOME: home,
    USERPROFILE: home,
    LOCALAPPDATA: env.LOCALAPPDATA || path.win32.join(home, "AppData", "Local"),
    APPDATA: env.APPDATA || path.win32.join(home, "AppData", "Roaming"),
  };
}

async function openWindow(platform: AuthPlatform, preferred: string | undefined, signal: AbortSignal): Promise<LoginWindow> {
  const target = PLATFORMS[platform];
  const home = userHome();
  const launchEnvironment = loginBrowserEnvironment(process.env, home);
  const candidates = process.platform === "win32"
    ? await Promise.all(windowsBrowserCandidates(process.env, home, preferred).map(async executablePath => ({
      executablePath, available: await fs.access(executablePath).then(() => true, () => false),
    })))
    : [];
  let browser;
  for (const candidate of candidates) {
    signal.throwIfAborted();
    if (!candidate.available) continue;
    try {
      browser = await chromium.launch({ executablePath: candidate.executablePath, headless: false, timeout: 8_000, env: launchEnvironment });
      break;
    } catch { /* Try the next installed browser. */ }
  }
  if (!browser) {
    for (const channel of new Set([preferred || "chrome", "chrome", "msedge"])) {
      signal.throwIfAborted();
      try {
        browser = await chromium.launch({ channel, headless: false, timeout: 8_000,
          ...(process.platform === "win32" ? { env: launchEnvironment } : {}) });
        break;
      } catch { /* Try the next installed browser. */ }
    }
  }
  if (!browser) throw new Error("No supported local browser.");
  const close = () => browser.close().catch(() => undefined);
  const onAbort = () => { void close(); };
  signal.addEventListener("abort", onAbort, { once: true });
  try {
    signal.throwIfAborted();
    const context = await browser.newContext({ viewport: null, locale: "zh-CN", acceptDownloads: false });
    const page = await context.newPage();
    await page.goto(target.login, { waitUntil: "domcontentloaded", timeout: 15_000 });
    return {
      cookies: async () => (await context.cookies()).filter(cookie => !cookie.partitionKey),
      async verify() {
        const response = await context.request.get(target.check, { maxRedirects: 0, timeout: 5_000 });
        try { return response.ok() ? await response.json() : null; }
        finally { await response.dispose(); }
      },
      async close() { signal.removeEventListener("abort", onAbort); await close(); },
    };
  } catch (error) {
    signal.removeEventListener("abort", onAbort);
    await close();
    throw error;
  }
}

export function confirmedLogin(platform: AuthPlatform, payload: unknown): boolean {
  const response = payload as { code?: unknown; success?: unknown; data?: { isLogin?: unknown; guest?: unknown } } | null;
  return platform === "bilibili" ? response?.code === 0 && response.data?.isLogin === true
    : response?.code === 0 && response.success !== false && response.data?.guest === false;
}

export class PlatformAuthManager implements PlatformAuthController {
  private active?: Attempt;
  private closed = false;
  private readonly outcomes: Partial<Record<AuthPlatform, { phase: Phase; change?: ConfigChange }>> = {};

  private readonly configuration: SetupConfiguration;

  constructor(envFile: string, private readonly env: NodeJS.ProcessEnv, private readonly options: AuthOptions = {}) {
    this.configuration = options.configuration ?? envConfiguration(envFile, env);
  }

  async start(platform: AuthPlatform): Promise<void> {
    if (this.closed || this.active) throw new SetupError(409, "请等当前登录操作结束，或先取消。");
    const attempt = { platform, controller: new AbortController(), finished: Promise.resolve() };
    this.active = attempt;
    this.outcomes[platform] = { phase: "waiting" };
    attempt.finished = this.run(attempt);
  }

  async cancel(platform: AuthPlatform): Promise<void> {
    const attempt = this.active;
    if (!attempt || attempt.platform !== platform || this.outcomes[platform]?.phase !== "waiting") return;
    attempt.controller.abort(new DOMException("Login cancelled.", "AbortError"));
    await attempt.finished;
  }

  private async run({ platform, controller }: Attempt): Promise<void> {
    const deadline = AbortSignal.timeout(this.options.timeoutMs ?? 180_000);
    const signal = AbortSignal.any([controller.signal, deadline]);
    const target = PLATFORMS[platform];
    const readCookies = async (window: LoginWindow) => (await window.cookies()).filter(cookie => {
      const domain = cookie.domain.replace(/^\./, "").toLowerCase();
      return (domain === target.site || domain.endsWith("." + target.site)) && (cookie.expires <= 0 || cookie.expires > Date.now() / 1000);
    });
    const sessionValues = (cookies: StoredCookie[]) => cookies.filter(cookie => cookie.name === target.session && cookie.value).map(cookie => cookie.value);
    let window: LoginWindow | undefined;
    try {
      const baseline = await this.configuration.read();
      if (this.env[`${target.prefix}_COOKIES_FILE`] !== undefined) throw new Error("Host cookie file override.");
      const preferred = this.options.configuration ? undefined : (await this.configuration.environment()).CATALYST_LOGIN_BROWSER?.trim();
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
        await delay(this.options.intervalMs ?? 4_000, undefined, { signal });
      }
      signal.throwIfAborted();
    } catch {
      const saving = this.outcomes[platform]?.phase === "saving";
      this.outcomes[platform] = { phase: !saving && controller.signal.aborted ? "cancelled" : !saving && deadline.aborted ? "expired" : "error" };
    } finally {
      await window?.close().catch(() => undefined);
      this.active = undefined;
    }
  }

  private async persist(platform: AuthPlatform, cookies: StoredCookie[], baseline: NodeJS.ProcessEnv): Promise<ConfigChange> {
    const prefix = PLATFORMS[platform].prefix;
    const directory = path.join(this.options.directory ?? path.join(homedir(), ".catalyst", "auth"), "cookies");
    await fs.mkdir(directory, { recursive: true, mode: 0o700 });
    const filename = path.join(directory, `${platform}.cookies.txt`);
    const temporary = path.join(directory, `.${platform}.${randomUUID()}.tmp`);
    const stat = await fs.lstat(filename).catch((error: NodeJS.ErrnoException) => error.code === "ENOENT" ? undefined : Promise.reject(error));
    if (stat && (!stat.isFile() || stat.size > 1024 * 1024)) throw new Error("Invalid managed cookie file.");
    const previous = stat ? await fs.readFile(filename) : undefined;
    const fields = { [`${prefix}_COOKIES_FILE`]: filename, [`${prefix}_COOKIES_FROM_BROWSER`]: "" };
    let replaced = false;
    try {
      const content = serializeNetscapeCookies(cookies);
      if (Buffer.byteLength(content) > 1024 * 1024) throw new Error("Cookie file too large.");
      await fs.writeFile(temporary, content, { flag: "wx", mode: 0o600 });
      const { revision: fromRevision, values } = await this.configuration.read();
      if (Object.keys(fields).some(key => (baseline[key] ?? "") !== (this.env[key] ?? values[key]))) throw new Error("Cookie settings changed.");
      await fs.rename(temporary, filename);
      replaced = true;
      const revision = await this.configuration.save(fromRevision, fields);
      return { fromRevision, revision, values: fields };
    } catch (error) {
      if (replaced) {
        if (previous === undefined) await fs.rm(filename, { force: true });
        else {
          await fs.writeFile(temporary, previous, { flag: "wx", mode: 0o600 });
          await fs.rename(temporary, filename);
        }
      }
      throw error;
    } finally { await fs.rm(temporary, { force: true }).catch(() => undefined); }
  }

  async status(): Promise<Record<AuthPlatform, PlatformAuthStatus>> {
    const { values } = await this.configuration.read();
    const config = { ...values, ...this.env };
    const status = (platform: AuthPlatform): PlatformAuthStatus => {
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

  async close(): Promise<void> {
    this.closed = true;
    const attempt = this.active;
    if (!attempt) return;
    await this.cancel(attempt.platform);
    await attempt.finished;
  }
}
