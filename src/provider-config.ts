import { AsyncLocalStorage } from "node:async_hooks";

export const VIDEO_PROVIDERS = ["gemini", "stepfun", "custom"] as const;
export type VideoProvider = (typeof VIDEO_PROVIDERS)[number];

const providerSnapshots = new AsyncLocalStorage<NodeJS.ProcessEnv>();

export function providerEnvironment(): NodeJS.ProcessEnv {
  return providerSnapshots.getStore() ?? process.env;
}

/** Include both the frozen invocation environment and the live environment after hot reload. */
export function sensitiveSecrets(): string[] {
  const secrets = new Set<string>();
  const snapshot = providerEnvironment();
  for (const env of snapshot === process.env ? [process.env] : [snapshot, process.env]) {
    for (const [key, value] of Object.entries(env)) {
      if (/(?:^|[_-])(?:key|token|secret|password|cookie)(?:$|[_-])/i.test(key) && !/COOKIES?(?:_FILE|_FROM_BROWSER)$/i.test(key) && value && value.length > 5) secrets.add(value);
    }
  }
  return [...secrets];
}

/** Freeze provider settings for one MCP invocation so hot reload cannot mix models. */
export function runWithProviderSnapshot<T>(operation: () => T): T {
  if (providerSnapshots.getStore()) return operation();
  return providerSnapshots.run({ ...process.env }, operation);
}

export function normalizeVideoProvider(value: string | undefined): VideoProvider {
  const provider = (value ?? "stepfun").trim().toLowerCase();
  if ((VIDEO_PROVIDERS as readonly string[]).includes(provider)) return provider as VideoProvider;
  throw new Error("CODEX_VIDEO_PROVIDER must be gemini, stepfun or custom.");
}

export function normalizeProviderBaseUrl(value: string, label: string, allowHttp = false): string {
  const trimmed = value.trim();
  let url: URL;
  try { url = new URL(trimmed); }
  catch { throw new Error(`${label} must be a valid HTTP(S) base URL.`); }
  if (!["http:", "https:"].includes(url.protocol) || (!allowHttp && url.protocol !== "https:")
    || url.username || url.password || url.search || url.hash) {
    throw new Error(`${label} must use ${allowHttp ? "HTTP or HTTPS" : "HTTPS"} without credentials, query parameters or a fragment.`);
  }
  return trimmed.replace(/\/+$/, "");
}

export function configuredCustomBaseUrl(env: NodeJS.ProcessEnv = providerEnvironment()): string {
  const value = env.CUSTOM_BASE_URL?.trim();
  if (!value) throw new Error("CUSTOM_BASE_URL is not configured for the custom provider.");
  return normalizeProviderBaseUrl(value, "CUSTOM_BASE_URL", true);
}

export function configuredStepfunBaseUrl(env: NodeJS.ProcessEnv = providerEnvironment()): string {
  const value = env.STEPFUN_BASE_URL?.trim();
  return value ? normalizeProviderBaseUrl(value, "STEPFUN_BASE_URL") : "https://api.stepfun.com/v1";
}

export function configuredVideoModel(env: NodeJS.ProcessEnv = providerEnvironment()): string {
  const provider = normalizeVideoProvider(env.CODEX_VIDEO_PROVIDER);
  if (provider === "gemini") return env.GEMINI_VIDEO_MODEL?.trim() || "gemini-2.5-flash";
  if (provider === "stepfun") return env.STEPFUN_VIDEO_MODEL?.trim() || "step-3.7-flash";
  const model = env.CUSTOM_VIDEO_MODEL?.trim();
  if (!model) throw new Error("CUSTOM_VIDEO_MODEL is not configured for the custom provider.");
  return model;
}

export function configuredAsrModel(env: NodeJS.ProcessEnv = providerEnvironment()): string {
  const provider = normalizeVideoProvider(env.CODEX_VIDEO_PROVIDER);
  if (provider === "gemini") return configuredVideoModel(env);
  if (provider === "stepfun") return env.STEPFUN_ASR_MODEL?.trim() || "stepaudio-2.5-asr";
  const model = env.CUSTOM_ASR_MODEL?.trim();
  if (!model) throw new Error("CUSTOM_ASR_MODEL is not configured for the custom provider.");
  return model;
}

export function configuredProviderEndpoint(env: NodeJS.ProcessEnv = providerEnvironment()): string {
  const provider = normalizeVideoProvider(env.CODEX_VIDEO_PROVIDER);
  if (provider === "gemini") return "https://generativelanguage.googleapis.com";
  return provider === "stepfun" ? configuredStepfunBaseUrl(env) : configuredCustomBaseUrl(env);
}
