import { constants as fsConstants, promises as fs } from "node:fs";
import { createRequire } from "node:module";
import { isAbsolute, join } from "node:path";
import { fileURLToPath } from "node:url";

const operatingSystemKeys = new Set([
  "APPDATA", "COMSPEC", "HOME", "HOMEDRIVE", "HOMEPATH", "LANG", "LOCALAPPDATA",
  "LOGNAME", "PATH", "PATHEXT", "SHELL", "SYSTEMDRIVE", "SYSTEMROOT",
  "TEMP", "TMP", "TMPDIR", "USER", "USERNAME", "USERPROFILE", "WINDIR",
]);

export class SetupError extends Error {}

function text(values, key, maximum = 4096) {
  const value = values?.[key];
  if (value === undefined || value === null || value === "") return "";
  if (typeof value !== "string" || value.length > maximum || /[\u0000-\u001f\u007f]/u.test(value)) throw new SetupError(`Invalid ${key} setting.`);
  return value.trim();
}

function secret(secrets, key, required = false) {
  const value = secrets?.[key];
  if (value === undefined || value === null || value === "") {
    if (required) throw new SetupError(`Missing ${key}.`);
    return "";
  }
  if (typeof value !== "string" || value.length > 4096 || /[\u0000-\u001f\u007f]/u.test(value)) throw new SetupError(`Invalid ${key} setting.`);
  return value.trim();
}

function model(value, fallback, label) {
  const selected = value || fallback;
  if (!selected || selected.length > 160 || /[\u0000-\u001f\u007f]/u.test(selected)) throw new SetupError(`Set a valid ${label}.`);
  return selected;
}

function endpoint(value, label, allowHttp = false) {
  let url;
  try { url = new URL(value); }
  catch { throw new SetupError(`Set a valid ${label}.`); }
  if (!["http:", "https:"].includes(url.protocol) || (!allowHttp && url.protocol !== "https:")
    || url.username || url.password || url.search || url.hash) {
    throw new SetupError(`${label} must use ${allowHttp ? "HTTP or HTTPS" : "HTTPS"} without credentials, query parameters or a fragment.`);
  }
  return url.toString().replace(/\/+$/, "");
}

function absolutePath(value, label, directory = false) {
  if (!isAbsolute(value)) throw new SetupError(`${label} must be an absolute path.`);
  return value;
}

async function existingPath(value, label, directory = false) {
  const path = absolutePath(value, label, directory);
  let info;
  try { info = await fs.stat(path); }
  catch { throw new SetupError(`${label} does not exist or cannot be read.`); }
  if (directory ? !info.isDirectory() : !info.isFile()) throw new SetupError(`${label} must name a ${directory ? "directory" : "file"}.`);
  return fs.realpath(path);
}

export function isolatedEnvironment(parent = process.env) {
  return Object.fromEntries(Object.entries(parent).filter(([key, value]) =>
    operatingSystemKeys.has(key.toUpperCase()) && typeof value === "string"));
}

export function configurationEnvironment(configuration, parent = process.env, { models = true, capabilities } = {}) {
  const { values = {}, secrets = {} } = configuration;
  const environment = isolatedEnvironment(parent);
  const provider = text(values, "provider") || "stepfun";
  if (!["stepfun", "gemini", "custom"].includes(provider)) throw new SetupError("Choose StepFun, Gemini or Custom.");
  environment.CODEX_VIDEO_PROVIDER = provider;
  const direct = new Set(capabilities ?? ["model.text", "model.image", "model.video", "model.asr"]);

  if (models && provider === "stepfun") {
    environment.STEPFUN_API_KEY = secret(secrets, "stepfun_api_key", true);
    environment.STEPFUN_BASE_URL = endpoint(text(values, "stepfun_base_url") || "https://api.stepfun.com/v1", "StepFun endpoint");
    environment.STEPFUN_VIDEO_MODEL = model(text(values, "stepfun_video_model"), "step-3.7-flash", "StepFun reader model");
    environment.STEPFUN_ASR_MODEL = model(text(values, "stepfun_asr_model"), "stepaudio-2.5-asr", "StepFun ASR model");
    environment.STEPFUN_ASR_LANGUAGE = text(values, "asr_language", 20) || "zh";
  } else if (models && provider === "gemini") {
    environment.GEMINI_API_KEY = secret(secrets, "gemini_api_key", true);
    environment.GEMINI_VIDEO_MODEL = model(text(values, "gemini_video_model"), "", "Gemini model");
  } else if (models) {
    environment.CUSTOM_BASE_URL = endpoint(text(values, "custom_base_url"), "Custom base URL", true);
    environment.CUSTOM_API_KEY = secret(secrets, "custom_api_key");
    if (["model.text", "model.image", "model.video"].some(capability => direct.has(capability)))
      environment.CUSTOM_VIDEO_MODEL = model(text(values, "custom_video_model"), "", "Custom reader model");
    if (direct.has("model.asr"))
      environment.CUSTOM_ASR_MODEL = model(text(values, "custom_asr_model"), "", "Custom ASR model");
  }

  const paths = [
    ["ytdlp_path", "YTDLP_PATH"],
    ["ytdlp_python", "YTDLP_PYTHON"],
    ["ffmpeg_path", "FFMPEG_PATH"],
    ["bilibili_cookies_file", "BILIBILI_COOKIES_FILE"],
    ["youtube_cookies_file", "YOUTUBE_COOKIES_FILE"],
    ["xiaohongshu_cookies_file", "XIAOHONGSHU_COOKIES_FILE"],
  ];
  for (const [field, name] of paths) {
    const value = text(values, field);
    if (value) environment[name] = absolutePath(value, field);
  }

  environment.DOTENV_CONFIG_PATH = process.platform === "win32" ? "NUL" : "/dev/null";
  environment.DOTENV_CONFIG_OVERRIDE = "";
  environment.DOTENV_CONFIG_QUIET = "true";
  environment.DOTENV_CONFIG_DEBUG = "";
  environment.CATALYST_DFSC_PLUGIN = "1";
  return environment;
}

export async function prepareRuntime(values = {}) {
  if (Number(process.versions.node.split(".")[0]) < 24) throw new SetupError("Catalyst requires Node.js 24 or newer.");
  const override = text(values, "runtime_directory");
  const runtimeDirectory = await existingPath(override || fileURLToPath(new URL("../runtime/", import.meta.url)), "Catalyst runtime directory", true);
  let manifest;
  try {
    manifest = JSON.parse(await fs.readFile(join(runtimeDirectory, "package.json"), "utf8"));
  } catch { throw new SetupError("Catalyst runtime package.json is missing or invalid."); }
  if (manifest.name !== "catalyst-video-research-mcp") throw new SetupError("The selected directory is not a Catalyst runtime.");
  const entry = join(runtimeDirectory, "dist", "index.js");
  try {
    const info = await fs.stat(entry);
    if (!info.isFile()) throw new Error();
  } catch { throw new SetupError("Build Catalyst with npm run build before starting the plugin."); }

  if (override) {
    const require = createRequire(join(runtimeDirectory, "package.json"));
    for (const dependency of ["dotenv", "@modelcontextprotocol/sdk/server/mcp.js", "@modelcontextprotocol/sdk/server/stdio.js", "@google/genai", "zod", "ffmpeg-static"]) {
      try { require.resolve(dependency); }
      catch { throw new SetupError("Catalyst dependencies are incomplete. Run npm ci in the selected runtime."); }
    }
  }

  const provider = text(values, "provider") || "stepfun";
  if (!["stepfun", "gemini", "custom"].includes(provider)) throw new SetupError("Choose StepFun, Gemini or Custom.");
  return { runtimeDirectory, entry, provider };
}

export async function prepareLaunch(configuration, parent = process.env, options) {
  const runtime = await prepareRuntime(configuration.values);
  const environment = configurationEnvironment(configuration, parent, options);
  for (const field of ["ytdlp_path", "ytdlp_python", "ffmpeg_path", "bilibili_cookies_file", "youtube_cookies_file", "xiaohongshu_cookies_file"]) {
    const value = text(configuration.values, field);
    if (value) await existingPath(value, field);
  }
  return { ...runtime, environment };
}

export async function checkExecutable(path, label) {
  if (!path) return;
  await fs.access(path, fsConstants.X_OK).catch(() => { throw new SetupError(`${label} is not executable.`); });
}

export async function checkReadable(path, label) {
  if (!path) return;
  await fs.access(path, fsConstants.R_OK).catch(() => { throw new SetupError(`${label} is not readable.`); });
}

export async function checkDownloader(environment) {
  if (environment.YTDLP_PYTHON) {
    await checkExecutable(environment.YTDLP_PYTHON, "yt-dlp Python");
    await checkReadable(environment.YTDLP_PATH, "yt-dlp script");
  } else {
    await checkExecutable(environment.YTDLP_PATH, "yt-dlp");
  }
}
