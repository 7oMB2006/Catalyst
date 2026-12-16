import { normalizeProviderBaseUrl } from "../provider-config.js";
import { SetupError, type SetupConfiguration } from "./config.js";
import { DfscTickets } from "./dfsc-ticket.js";
import { startSetup } from "./server.js";

const fields = {
  CODEX_VIDEO_PROVIDER: "provider",
  STEPFUN_BASE_URL: "stepfun_base_url",
  STEPFUN_VIDEO_MODEL: "stepfun_video_model",
  STEPFUN_ASR_MODEL: "stepfun_asr_model",
  GEMINI_VIDEO_MODEL: "gemini_video_model",
  CUSTOM_BASE_URL: "custom_base_url",
  CUSTOM_VIDEO_MODEL: "custom_video_model",
  CUSTOM_ASR_MODEL: "custom_asr_model",
  STEPFUN_ASR_LANGUAGE: "asr_language",
  FFMPEG_PATH: "ffmpeg_path",
  YTDLP_PATH: "ytdlp_path",
  YTDLP_PYTHON: "ytdlp_python",
  BILIBILI_COOKIES_FILE: "bilibili_cookies_file",
  YOUTUBE_COOKIES_FILE: "youtube_cookies_file",
  XIAOHONGSHU_COOKIES_FILE: "xiaohongshu_cookies_file",
} as const;
const keyFields = {
  STEPFUN_API_KEY: "stepfun_api_key",
  GEMINI_API_KEY: "gemini_api_key",
  CUSTOM_API_KEY: "custom_api_key",
} as const;
const object = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === "object" && !Array.isArray(value));
interface Snapshot {
  revision: string; values: Record<string, string>; hasSecret: Record<string, boolean>; writable?: boolean;
  routing?: { revision: string };
}
type Request = (body?: unknown) => Promise<Snapshot>;

export function dfscConfiguration(request: Request, environment: SetupConfiguration["environment"], options: { readOnly?: boolean } = {}): SetupConfiguration {
  let queue = Promise.resolve<unknown>(undefined);
  const run = (body?: unknown) => {
    const next = queue.then(() => request(body));
    queue = next.catch(() => undefined);
    return next;
  };
  return {
    async read() {
      const data = await run();
      return {
        revision: data.revision, overrides: [], readOnly: options.readOnly || data.writable === false, routing: data.routing,
        values: {
          ...Object.fromEntries(Object.entries(fields).map(([name, id]) => [name, data.values[id] ?? ""])),
          BILIBILI_COOKIES_FROM_BROWSER: "", XIAOHONGSHU_COOKIES_FROM_BROWSER: "",
        },
        configured: Object.fromEntries(Object.entries(keyFields).map(([name, id]) => [name, data.hasSecret[id] === true])),
      };
    },
    environment,
    async save(revision, changes, routeChange) {
      if (typeof revision !== "string" || !object(changes)) throw new SetupError(400, "Send a configuration revision and settings.");
      const current = await run();
      if (current.revision !== revision) throw new SetupError(409, "插件设置已更改。请刷新后重新提交。");
      const values: Record<string, string> = {};
      const secrets: Record<string, { action: "replace"; value: string }> = {};
      for (const [name, value] of Object.entries(changes)) {
        if (typeof value !== "string" || value.length > 4096 || /[\x00-\x1f\x7f]/u.test(value))
          throw new SetupError(422, "Send only supported single-line settings.");
        if (name === "BILIBILI_COOKIES_FROM_BROWSER" || name === "XIAOHONGSHU_COOKIES_FROM_BROWSER") {
          if (value === "") continue;
          throw new SetupError(422, "在 DFSC 中请使用登录卡片或本机 Cookie 文件。");
        }
        if (Object.hasOwn(keyFields, name)) {
          if (value.trim()) secrets[keyFields[name as keyof typeof keyFields]] = { action: "replace", value: value.trim() };
        } else if (Object.hasOwn(fields, name)) {
          values[fields[name as keyof typeof fields]] = value.trim();
        } else throw new SetupError(422, "This field is not editable in the Catalyst WebUI.");
      }
      for (const [id, key, fallback] of [
        ["stepfun_base_url", "stepfun_api_key", "https://api.stepfun.com/v1"],
        ["custom_base_url", "custom_api_key", ""],
      ] as const) {
        if (!Object.hasOwn(values, id)) continue;
        try {
          const next = values[id] || fallback;
          if (next) normalizeProviderBaseUrl(next, id.toUpperCase(), id === "custom_base_url");
          if ((current.values[id] || fallback) !== next && current.hasSecret[key] && !secrets[key])
            throw new SetupError(422, "切换接口地址时请重新填写对应的 API Key。");
        } catch (error) {
          if (error instanceof SetupError) throw error;
          throw new SetupError(422, "请填写有效的接口地址。");
        }
      }
      if (routeChange !== undefined && (!object(routeChange) || !current.routing || routeChange.selection !== current.routing.revision
        || !object(routeChange.models) || !Array.isArray(routeChange.independentCapabilities)))
        throw new SetupError(409, "模型来源已更改。请重新打开页面后再保存。");
      const routing = routeChange === undefined ? {} : {
        routing: { models: routeChange.models, independentCapabilities: routeChange.independentCapabilities,
          ...(routeChange.accountRevision !== undefined ? { accountRevision: routeChange.accountRevision } : {}) },
      };
      return (await run({ revision, values, secrets,
        ...(current.routing && { selection: current.routing.revision }), ...routing })).revision;
    },
  };
}

export function dfscReaderConfiguration(
  read: () => Promise<{ revision: string; values: Record<string, string>; secrets: Record<string, unknown> }>,
  environment: SetupConfiguration["environment"],
): SetupConfiguration {
  return dfscConfiguration(async body => {
    if (body !== undefined) throw new SetupError(409, "当前 DFSC 托管 WebUI 为只读。请在插件配置中修改独立模型、工具路径或平台 Cookie。");
    const data = await read();
    const hasSecret = Object.fromEntries(Object.values(keyFields).map(id => {
      const secret = data.secrets[id];
      return [id, typeof secret === "string" ? Boolean(secret) : Boolean(secret && typeof secret === "object"
        && (secret as { action?: string }).action !== "delete")];
    }));
    return { revision: data.revision, values: data.values, hasSecret };
  }, environment, { readOnly: true });
}

function ipcSettings(): Request {
  let sequence = 0;
  return body => new Promise((resolve, reject) => {
    const id = ++sequence;
    const unavailable = () => new SetupError(503, "Catalyst 设置暂不可用。请从 DFSC 重新打开页面。");
    const finish = (error?: SetupError, data?: Snapshot) => {
      clearTimeout(timeout);
      process.off("message", respond);
      process.off("disconnect", disconnected);
      if (error) reject(error);
      else resolve(data!);
    };
    const respond = (message: unknown) => {
      if (!object(message) || message.type !== "dfsc-webui-settings-result" || message.id !== id) return;
      if (message.error === "stale-configuration") finish(new SetupError(409, "插件设置已更改。请刷新后重新提交。"));
      else if (message.error === "host-selection-incomplete")
        finish(new SetupError(409, "插件设置已保存，但模型来源未更新。请重新打开页面并重新保存来源。"));
      else if (message.error === "webui-key-required")
        finish(new SetupError(422, "切换接口地址时请重新填写对应的 API Key。"));
      else if (message.error === "read-only")
        finish(new SetupError(409, "模型来源已失效。请先重新选择并保存模型来源。"));
      else if (message.error === "invalid-configuration") finish(new SetupError(422, "配置无效。请检查已填写的字段。"));
      else if (object(message.data) && typeof message.data.revision === "string"
        && object(message.data.values) && object(message.data.hasSecret)) finish(undefined, message.data as unknown as Snapshot);
      else finish(unavailable());
    };
    const disconnected = () => finish(unavailable());
    const timeout = setTimeout(disconnected, 5000);
    process.on("message", respond);
    process.once("disconnect", disconnected);
    if (!process.connected) { disconnected(); return; }
    process.send?.({ type: "dfsc-webui-settings", id, ...(body === undefined ? {} : { body }) },
      (error: Error | null) => { if (error) disconnected(); });
  });
}

export function startDfscSetup(options: {
  port: number; profile: string; instance: string; key: string; entry: string;
  environment: SetupConfiguration["environment"];
  configuration?: SetupConfiguration;
}) {
  const { port, profile, instance, key, entry, environment } = options;
  const assets = new URL("../../web/setup/", import.meta.url);
  return startSetup({
    envFile: "", node: process.execPath, entry, env: {}, assets,
    runHost: async () => { throw new SetupError(404, "Not found."); },
    dfsc: { port, profile, tickets: new DfscTickets(instance, port, key),
      configuration: options.configuration ?? dfscConfiguration(ipcSettings(), environment) },
  });
}
