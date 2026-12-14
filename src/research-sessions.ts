import { createHash } from "node:crypto";
import { z } from "zod";
import type { LongVideoContinuation, LongVideoDependencies, LongVideoRequest, LongVideoResult } from "./long-video-contracts.js";
import { researchLongVideo } from "./long-video.js";
import { ResearchSessionError, ResearchSessionStore, type ResearchSessionRecord } from "./research-session-store.js";
import { getConfiguredVideoProvider, redactSensitiveText } from "./video-analysis.js";
import { configuredAsrModel, configuredProviderEndpoint, configuredVideoModel, providerEnvironment, runWithProviderSnapshot, sensitiveSecrets } from "./provider-config.js";
import { dfscModelRevision } from "./dfsc-model-routing.js";
import { redactCredentialPatterns } from "./redaction.js";

export interface SessionExecutionOptions {
  store?: ResearchSessionStore;
  dependencies?: Partial<LongVideoDependencies>;
  signal?: AbortSignal;
  saveSession?: boolean;
}
export interface ResumeResearchOptions {
  url?: string;
  timeoutSeconds?: number;
  windowTimeoutSeconds?: number;
  maxDownloadMB?: number;
}
export interface FollowUpResearchOptions extends ResumeResearchOptions {
  question: string;
  mode?: "language" | "multimodal";
  maxDetailWindows?: number;
  detailWindowSeconds?: number;
}

const followUpSchema = z.strictObject({
  question: z.string().trim().min(3), mode: z.enum(["language", "multimodal"]).default("language"),
  url: z.string().min(1).max(8192).optional(),
  timeoutSeconds: z.number().min(5).max(1800).optional(),
  windowTimeoutSeconds: z.number().int().min(15).max(600).optional(),
  maxDownloadMB: z.number().int().min(32).max(2048).optional(),
  maxDetailWindows: z.number().int().min(0).max(4).optional(),
  detailWindowSeconds: z.number().int().min(30).max(300).optional(),
}).refine((value) => value.mode === "language" ? (value.maxDetailWindows ?? 0) === 0 : (value.maxDetailWindows ?? 2) >= 1,
  { message: "Language follow-ups require maxDetailWindows=0; multimodal follow-ups require 1 to 4 detail windows." });

/** Compatibility identifies processing semantics, never a credential or signed source URL. */
export function sessionCompatibility(request?: Pick<LongVideoRequest, "language">): string {
  const binding = dfscModelRevision();
  if (binding) return createHash("sha256").update(JSON.stringify(["dfsc-long-video-v1", binding, request?.language])).digest("hex");
  const provider = getConfiguredVideoProvider();
  return createHash("sha256").update(JSON.stringify({
    engine: "long-video-session-v1", provider,
    model: configuredVideoModel(),
    asr: configuredAsrModel(),
    asrLanguage: provider === "stepfun" ? request?.language ?? providerEnvironment().STEPFUN_ASR_LANGUAGE ?? "zh" : request?.language ?? null,
    endpoint: configuredProviderEndpoint(),
  })).digest("hex");
}

function safeUrl(value: string): string {
  try {
    const url = new URL(value); url.username = ""; url.password = ""; url.hash = "";
    const sourceIdHost = /(^|\.)bilibili\.com$/i.test(url.hostname)
      || /(^|\.)youtube\.com$/i.test(url.hostname) || url.hostname.toLowerCase() === "youtu.be";
    for (const key of [...url.searchParams.keys()]) if (!(sourceIdHost && ["p", "v"].includes(key))) url.searchParams.delete(key);
    return url.toString();
  } catch { return redactSensitiveText(value); }
}

/** A persisted snapshot contains research text and public identities, never acquisition inputs. */
export function sanitizeResearchSnapshot<T>(result: T): T {
  const visit = (value: unknown, key = ""): unknown => {
    const normalizedKey = key.replace(/([a-z0-9])([A-Z])/g, "$1_$2").replace(/([A-Z]+)([A-Z][a-z])/g, "$1_$2").replace(/-/g, "_").toLowerCase();
    const segments = normalizedKey.split("_").filter(Boolean);
    const sensitiveSegment = segments.some((segment, index) =>
      ["authorization", "cookie", "cookies", "secret", "secrets", "password", "passwords", "token", "tokens", "signature", "signatures", "header", "headers", "directory", "directories", "credential", "credentials"].includes(segment)
      || (["api", "access", "secret", "session", "client"].includes(segments[index - 1]) && ["key", "keys"].includes(segment))
      || (["media", "download"].includes(segments[index - 1]) && ["url", "urls"].includes(segment)));
    const metadataSuffix = /(?:count|counts|usage|limit|budget|length|size|name|id)$/;
    const mediaPathKey = /(?:^|_)(?:file|audio|video|media|download|local)_?paths?$/i.test(normalizedKey);
    const sensitiveKey = (sensitiveSegment && !metadataSuffix.test(normalizedKey)) || mediaPathKey;
    if (sensitiveKey || mediaPathKey) return "[redacted]";
    if (typeof value === "string") return ["url", "urls", "sourceUrl", "canonicalUrl"].includes(key) ? safeUrl(redactSecrets(value)) : redactSensitiveText(value);
    if (Array.isArray(value)) return value.map((item) => visit(item, key));
    if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, visit(v, k)]));
    return value;
  };
  return visit(result) as T;
}
export function sanitizeSessionResult(result: LongVideoResult): LongVideoResult { return sanitizeResearchSnapshot(result); }
function redactSecrets(value: string): string {
  for (const secret of sensitiveSecrets()) value = value.replaceAll(secret, "[redacted]");
  return redactCredentialPatterns(value, "[redacted]");
}

async function execute(request: LongVideoRequest, options: SessionExecutionOptions, saved?: ResearchSessionRecord, materialReuse?: LongVideoContinuation["materialReuse"], runtime?: ResumeResearchOptions): Promise<LongVideoResult> {
  if (options.saveSession === false && !saved) return researchLongVideo(request, options.dependencies, options.signal, { materialReuse });
  const store = options.store ?? new ResearchSessionStore(), id = saved?.id ?? store.newId();
  let finished: LongVideoResult | undefined;
  try {
    return await store.withLock(id, async () => {
    // Load under the operation lock so concurrent resumes cannot use a stale revision.
    const current = saved ? await store.load(id) : undefined;
    if (current && current.compatibility !== sessionCompatibility(current.request)) throw new ResearchSessionError("SESSION_INCOMPATIBLE", "The configured provider, model, ASR settings or engine changed. Start a new research session.");
    if (current) request = {
      ...current.request,
      ...(runtime?.url !== undefined ? { url: runtime.url } : {}),
      ...(runtime?.timeoutSeconds !== undefined ? { timeoutSeconds: runtime.timeoutSeconds } : {}),
      ...(runtime?.windowTimeoutSeconds !== undefined ? { windowTimeoutSeconds: runtime.windowTimeoutSeconds } : {}),
      ...(runtime?.maxDownloadMB !== undefined ? { maxDownloadMB: runtime.maxDownloadMB } : {}),
    };
    let revision = current?.revision ?? 0;
    const created = current?.created_at ?? new Date().toISOString();
    const completed = new Set(current?.result.segments.filter((s) => s.status === "complete").map((s) => s.id) ?? []);
    let lastSaved: LongVideoResult["session"] = current?.result.session ?? null;
    const research = await researchLongVideo(request, options.dependencies, options.signal, {
      previous: current?.result,
      materialReuse,
      onCheckpoint: async (result, signal) => {
        if (!result.video || !result.plan) return;
        const updated = new Date().toISOString();
        const info = { id, revision: revision + 1, created_at: created, updated_at: updated,
          reused_segments: completed.size,
          processed_segments: result.segments.filter((s) => !completed.has(s.id) && s.status !== "pending").length };
        const snapshot = sanitizeSessionResult({ ...result, session: info });
        const record: ResearchSessionRecord = { schema_version: "1", id, revision: revision + 1, created_at: created, updated_at: updated, compatibility: sessionCompatibility(request), request: snapshot.request as LongVideoRequest, result: snapshot };
        await store.save(record, revision || null, { signal });
        revision++; result.session = info; lastSaved = info;
      },
    });
    // If saving failed, advertise only the last durable revision, never a non-existent checkpoint.
    research.session = lastSaved;
    finished = sanitizeSessionResult(research);
    return finished;
  });
  } catch (error) {
    if (finished && error instanceof ResearchSessionError && error.code === "SESSION_LOCK_RELEASE_FAILED" && error.committed) {
      finished.warnings.push("Research completed, but the session lock could not be released or marked for recovery.");
      return finished;
    }
    throw error;
  }
}

export async function startLongVideoResearch(request: LongVideoRequest, options: SessionExecutionOptions = {}): Promise<LongVideoResult> {
  return runWithProviderSnapshot(() => execute(request, options));
}

export async function resumeLongVideoResearch(id: string, runtime: ResumeResearchOptions = {}, options: SessionExecutionOptions = {}): Promise<LongVideoResult> {
  return runWithProviderSnapshot(() => resumeLongVideoResearchInner(id, runtime, options));
}

async function resumeLongVideoResearchInner(id: string, runtime: ResumeResearchOptions, options: SessionExecutionOptions): Promise<LongVideoResult> {
  const store = options.store ?? new ResearchSessionStore();
  const saved = await store.load(id);
  return execute(saved.request, { ...options, store }, saved, undefined, runtime);
}

/** A follow-up snapshots one compatible parent and saves an independent, resumable question. */
export async function followUpLongVideoResearch(id: string, runtime: FollowUpResearchOptions, options: Omit<SessionExecutionOptions, "saveSession"> = {}): Promise<LongVideoResult> {
  return runWithProviderSnapshot(() => followUpLongVideoResearchInner(id, runtime, options));
}

async function followUpLongVideoResearchInner(id: string, runtime: FollowUpResearchOptions, options: Omit<SessionExecutionOptions, "saveSession">): Promise<LongVideoResult> {
  const parsed = followUpSchema.safeParse(runtime);
  if (!parsed.success) throw new ResearchSessionError("INVALID_REQUEST", "Supply a new question and valid follow-up mode and budgets. Language follow-ups require zero detail windows; multimodal follow-ups require one to four.");
  const input = parsed.data, store = options.store ?? new ResearchSessionStore();
  const parent = await store.withLock(id, async () => {
    const record = await store.load(id);
    if (record.compatibility !== sessionCompatibility(record.request)) throw new ResearchSessionError("SESSION_INCOMPATIBLE", "The configured provider, model, ASR settings or engine changed. Start a new research session.");
    return record;
  });
  const request: LongVideoRequest = {
    ...parent.request, question: input.question, mode: input.mode,
    maxDetailWindows: input.maxDetailWindows ?? (input.mode === "language" ? 0 : 2),
  };
  if (input.detailWindowSeconds !== undefined) request.detailWindowSeconds = input.detailWindowSeconds;
  if (input.url !== undefined) request.url = input.url;
  if (input.timeoutSeconds !== undefined) request.timeoutSeconds = input.timeoutSeconds;
  if (input.windowTimeoutSeconds !== undefined) request.windowTimeoutSeconds = input.windowTimeoutSeconds;
  if (input.maxDownloadMB !== undefined) request.maxDownloadMB = input.maxDownloadMB;
  return execute(request, { ...options, store, saveSession: true }, undefined,
    { result: parent.result, parentSessionId: parent.id, parentRevision: parent.revision });
}
