import test from "node:test";
import { once } from "node:events";
import { createServer as createHttpsServer } from "node:https";
import type { AddressInfo } from "node:net";
import { promisify } from "node:util";
import { createRequire } from "node:module";
import { runProcess } from "../src/process.js";
import { researchResultSchema } from "../src/result-schema.js";
import { discoveryResultSchema } from "../src/discovery-schema.js";
import { comparisonResultSchema } from "../src/comparison-schema.js";
import { followupPlanResultSchema } from "../src/followup-plan-schema.js";
import type { ResearchResult } from "../src/contracts.js";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { promises as fs } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { CallToolResultSchema } from "@modelcontextprotocol/sdk/types.js";
import { longVideoResultSchema } from "../src/long-video-schema.js";
import { researchLongVideo } from "../src/long-video.js";
import { ResearchSessionStore, type ResearchSessionRecord } from "../src/research-session-store.js";

let compiledServer: Promise<void> | undefined;
function buildServer(): Promise<void> {
  return compiledServer ??= new Promise((resolve, reject) => {
    execFile(process.execPath, ["node_modules/typescript/bin/tsc", "-p", "tsconfig.build.json"], {cwd:process.cwd(),maxBuffer:1024*1024}, error => error ? reject(error) : resolve());
  });
}

async function connect(directory: string, entry = "index", options: { hook?: string; compiled?: boolean; compiledEntry?: string; env?: Record<string, string> } = {}) {
  if (options.compiled && !options.compiledEntry) await buildServer();
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [...(options.hook ? ["--import", pathToFileURL(options.hook).href] : []), ...(options.compiled ? [options.compiledEntry ?? `dist/${entry}.js`] : ["--import", "tsx", `src/${entry}.ts`])],
    cwd: process.cwd(),
    stderr: "pipe",
    env: { ...Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined)), CATALYST_SESSION_DIR: directory, ...options.env },
  });
  const client = new Client({ name: "catalyst-protocol-test", version: "1.0" });
  try { await client.connect(transport); return client; }
  catch (error) { await transport.close(); throw error; }
}

function textContent(response: ReturnType<typeof CallToolResultSchema.parse>): string {
  const content = response.content.find((item) => item.type === "text");
  assert.ok(content && content.type === "text");
  return content.text;
}

test("default stdio exposes source reading and recovery while rejecting every retired workflow without external work", { timeout: 20_000 }, async () => {
  const directory = await fs.mkdtemp(join(tmpdir(), "catalyst default boundary "));
  const sessions = join(directory, "sessions"), tasks = join(directory, "tasks");
  const hook = join(directory, "reject-external.mjs"), log = join(directory, "external-work.log");
  let client: Client | undefined;
  await fs.mkdir(sessions); await fs.mkdir(tasks);
  await fs.writeFile(hook, `
import cp from "node:child_process";
import { appendFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
const blocked = kind => { appendFileSync(process.env.CATALYST_TEST_EXTERNAL_LOG, kind + "\\n"); throw new Error("Unexpected external work"); };
globalThis.fetch = async () => blocked("fetch");
cp.spawn = () => blocked("spawn");
cp.execFile = () => blocked("execFile");
syncBuiltinESMExports();
`);
  try {
    client = await connect(sessions, "index", { hook, compiled: true, env: {
      CATALYST_TASK_DIR: tasks, CATALYST_TEST_EXTERNAL_LOG: log, CODEX_VIDEO_PROVIDER: "unsupported-must-not-be-used",
    } });
    const tools = (await client.listTools()).tools;
    assert.deepEqual(tools.map(tool => tool.name).sort(), [
      "analyze_bilibili_video", "analyze_long_video_url", "analyze_video", "analyze_video_url", "analyze_xiaohongshu_note",
      "delete_research_session", "discover_bilibili_videos", "get_research_session", "inspect_video_window",
      "list_research_sessions", "resume_long_video_research",
    ]);
    const unknown = randomUUID();
    for (const name of [
      "start_research_task", "continue_research_task", "follow_up_research_task", "get_research_task",
      "list_research_tasks", "delete_research_task", "compare_research_materials", "plan_research_followup", "follow_up_long_video_research",
    ]) {
      const response = CallToolResultSchema.parse(await client.callTool({ name, arguments: {} }));
      assert.equal(response.isError, true, name);
      assert.match(textContent(response), new RegExp(`Tool ${name} not found`));
      assert.equal(response.structuredContent, undefined);
    }
    const longTool = tools.find(tool => tool.name === "analyze_long_video_url")!;
    assert.ok(longTool.outputSchema); assert.equal(longTool.annotations?.readOnlyHint, false);
    assert.equal((longTool.inputSchema.properties?.save_session as Record<string, unknown>).default, true);
    assert.equal((longTool.inputSchema.properties?.segment_seconds as Record<string, unknown>).default, 600);
    const resumeTool = tools.find(tool => tool.name === "resume_long_video_research")!;
    assert.ok(resumeTool.outputSchema); assert.equal(resumeTool.inputSchema.properties?.question, undefined);
    for (const name of ["analyze_video", "inspect_video_window", "analyze_bilibili_video"]) {
      const tool = tools.find((entry) => entry.name === name)!;
      assert.equal((tool.inputSchema.properties?.timeout_seconds as Record<string, unknown>).default, 240);
    }
    for (const name of ["get_research_session", "resume_long_video_research", "delete_research_session"]) {
      const missing = CallToolResultSchema.parse(await client.callTool({ name, arguments: { session_id: unknown } }));
      assert.equal(missing.isError, true); assert.equal(JSON.parse(textContent(missing)).error.code, "SESSION_NOT_FOUND");
    }
    const changedQuestion = CallToolResultSchema.parse(await client.callTool({
      name: "resume_long_video_research", arguments: { session_id: unknown, question: "A later question belongs to the harness" },
    }));
    assert.equal(changedQuestion.isError, true); assert.match(textContent(changedQuestion), /unrecognized|question|unknown key/i);
    assert.deepEqual((await client.callTool({ name: "list_research_sessions", arguments: {} })).structuredContent, { sessions: [] });
    assert.deepEqual(await fs.readdir(sessions), []); assert.deepEqual(await fs.readdir(tasks), []);
    await assert.rejects(fs.readFile(log), { code: "ENOENT" });
  } finally {
    await client?.close(); await fs.rm(directory, { recursive: true, force: true });
  }
});

test("core: compiled Bilibili reading resumes only the failed middle window in a fresh stdio process", { timeout: 20_000 }, async () => {
  const directory = await fs.mkdtemp(join(tmpdir(), "catalyst default resume "));
  const sessions = join(directory, "sessions"), tasks = join(directory, "tasks");
  const hook = join(directory, "caption-provider.mjs"), log = join(directory, "requests.jsonl");
  let client: Client | undefined;
  await fs.mkdir(sessions); await fs.mkdir(tasks);
  // Every response is local, and any acquisition subprocess or unlisted request fails.
  await fs.writeFile(hook, `
import cp from "node:child_process";
import { appendFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
const record = value => appendFileSync(process.env.CATALYST_TEST_REQUEST_LOG, JSON.stringify(value) + "\\n");
const blocked = kind => { record({unexpected:kind}); throw new Error("Unexpected acquisition"); };
const originalSpawn = cp.spawn;
cp.spawn = (command, args, options) => command === process.execPath && Array.isArray(args) && args[0] === "-e"
  ? originalSpawn(command, args, options)
  : blocked("spawn");
cp.execFile = () => blocked("execFile"); syncBuiltinESMExports();
const json = value => new Response(JSON.stringify(value), {headers:{"Content-Type":"application/json"}});
globalThis.fetch = async (input, init = {}) => {
  const url = new URL(typeof input === "string" ? input : input.url ?? input.toString());
  if (url.hostname === "api.bilibili.com" && url.pathname === "/x/web-interface/view") {
    record({kind:"metadata"});
    return json({code:0,data:{aid:1,cid:2,title:"Three caption windows",desc:"Attention",duration:360,owner:{name:"Fixture",mid:1},pubdate:1,tname:"Knowledge",stat:{},pages:[{cid:2,duration:360,part:"Selected source"}]}});
  }
  if (url.hostname === "api.bilibili.com" && url.pathname === "/x/tag/archive/tags") return json({code:0,data:[]});
  if (url.hostname === "api.bilibili.com" && url.pathname === "/x/player/v2") return json({code:0,data:{subtitle:{subtitles:[{subtitle_url:"https://captions.fixture/attention.json",lan:"en"}]}}});
  if (url.hostname === "captions.fixture") {
    record({kind:"captions"});
    return json({body:[{from:0,to:120,content:"Queries and keys determine attention weights."},{from:120,to:240,content:"Values are combined using the resulting weights."},{from:240,to:360,content:"The output is the weighted sum of values."}]});
  }
  if (url.hostname === "provider.fixture" && url.pathname === "/v1/chat/completions") {
    const prompt = JSON.parse(init.body).messages[0].content;
    const synthesis = prompt.includes("SYNTHESIS:");
    const marker = synthesis ? "EVIDENCE:\\n\\n" : "PRIMARY EVIDENCE:\\n\\n";
    const evidence = JSON.parse(prompt.slice(prompt.lastIndexOf(marker) + marker.length));
    const primary = evidence.find(item => item.kind !== "metadata");
    record({kind:"model",phase:synthesis ? "synthesis" : primary.id});
    const report = !synthesis && primary.id === process.env.CATALYST_TEST_FAIL_WINDOW ? "unstructured partial fixture" : JSON.stringify({analysis:primary.content,findings:[{statement:primary.content,evidence_ids:[primary.id],limitations:["Fixture model interpretation"]}],relevance_score:1});
    return json({choices:[{message:{content:report}}]});
  }
  return blocked(url.hostname + url.pathname);
};
`);
  const env = {
    CATALYST_TASK_DIR: tasks, CATALYST_TEST_REQUEST_LOG: log,
    CODEX_VIDEO_PROVIDER: "stepfun", STEPFUN_BASE_URL: "https://provider.fixture/v1", STEPFUN_API_KEY: "fixture-unusable-resume-key",
  };
  const requests = async () => (await fs.readFile(log, "utf8")).trim().split("\n").map(line => JSON.parse(line) as {kind?: string; phase?: string; unexpected?: string});
  try {
    client = await connect(sessions, "index", { hook, compiled: true, env: { ...env, CATALYST_TEST_FAIL_WINDOW: "overview:2:source" } });
    const started = CallToolResultSchema.parse(await client.callTool({ name: "analyze_long_video_url", arguments: {
      url: "https://www.bilibili.com/video/BV1DTxXzUEvW/", question: "How are attention weights used?", mode: "language", language: "en",
      segment_seconds: 120, max_detail_windows: 0, timeout_seconds: 15, window_timeout_seconds: 15,
    } }));
    assert.notEqual(started.isError, true);
    assert.deepEqual(JSON.parse(textContent(started)), started.structuredContent);
    const partial = longVideoResultSchema.parse(started.structuredContent);
    assert.equal(partial.status, "partial"); assert.deepEqual(partial.segments.map(segment => segment.status), ["complete", "partial", "complete"]);
    assert.deepEqual(partial.coverage.unreviewed, [{start_seconds:120,end_seconds:240}]); assert.ok(partial.session);
    const successful = [partial.segments[0], partial.segments[2]];
    const retained = successful.map(segment => {
      const raw = partial.evidence.find(item => item.kind === "caption" && segment.evidence_ids.includes(item.id));
      assert.ok(raw);
      return raw;
    });
    assert.deepEqual(retained.map(item => item.time_range), [
      {start_seconds:0,end_seconds:120}, {start_seconds:240,end_seconds:360},
    ]);
    assert.ok(retained[0].content?.includes("Queries and keys determine attention weights."));
    assert.ok(retained[1].content?.includes("The output is the weighted sum of values."));
    const before = await requests();
    assert.deepEqual(before.filter(item => item.kind === "model").map(item => item.phase), ["overview:1:source", "overview:2:source", "overview:3:source", "synthesis"]);
    await client.close(); client = undefined;

    client = await connect(sessions, "index", { hook, compiled: true, env: { ...env, CATALYST_TEST_FAIL_WINDOW: "" } });
    const read = CallToolResultSchema.parse(await client.callTool({name:"get_research_session",arguments:{session_id:partial.session.id}}));
    assert.deepEqual(longVideoResultSchema.parse(read.structuredContent), partial); assert.deepEqual(await requests(), before);
    const resumed = CallToolResultSchema.parse(await client.callTool({name:"resume_long_video_research",arguments:{session_id:partial.session.id,timeout_seconds:15,window_timeout_seconds:15}}));
    assert.notEqual(resumed.isError, true);
    assert.deepEqual(JSON.parse(textContent(resumed)), resumed.structuredContent);
    const complete = longVideoResultSchema.parse(resumed.structuredContent);
    assert.equal(complete.status, "complete"); assert.equal(complete.session?.id, partial.session.id);
    assert.deepEqual(complete.segments.map(segment => segment.status), ["complete", "complete", "complete"]);
    assert.equal(complete.session?.reused_segments, 2); assert.equal(complete.session?.processed_segments, 1);
    assert.deepEqual([complete.segments[0], complete.segments[2]], successful);
    for (const item of retained) assert.deepEqual(complete.evidence.find(evidence => evidence.id === item.id), item);
    assert.equal(complete.coverage.overview_complete, true); assert.deepEqual(complete.coverage.unreviewed, []);
    const after = await requests(), fresh = after.slice(before.length);
    assert.deepEqual(fresh.filter(item => item.kind === "model").map(item => item.phase), ["overview:2:source", "synthesis"]);
    assert.ok(after.every(item => !item.unexpected)); assert.deepEqual(await fs.readdir(tasks), []);
    const stored = CallToolResultSchema.parse(await client.callTool({name:"get_research_session",arguments:{session_id:partial.session.id}}));
    assert.deepEqual(longVideoResultSchema.parse(stored.structuredContent), complete); assert.deepEqual(await requests(), after);
  } finally { await client?.close(); await fs.rm(directory, {recursive:true,force:true}); }
});

test("the explicit legacy stdio entry retains all twenty tools and structured routing failures", { timeout: 20_000 }, async () => {
  const directory = await fs.mkdtemp(join(tmpdir(), "catalyst-protocol-"));
  let client: Client | undefined;
  try {
    client = await connect(directory, "legacy-research");
    const tools = await client.listTools();
    assert.deepEqual(tools.tools.map((tool) => tool.name).sort(), [
      "analyze_bilibili_video", "analyze_long_video_url", "analyze_video", "analyze_video_url", "analyze_xiaohongshu_note", "compare_research_materials", "continue_research_task", "delete_research_session", "delete_research_task", "discover_bilibili_videos", "follow_up_long_video_research", "follow_up_research_task", "get_research_session", "get_research_task", "inspect_video_window", "list_research_sessions", "list_research_tasks", "plan_research_followup", "resume_long_video_research", "start_research_task",
    ]);
    assert.ok(tools.tools.find((tool) => tool.name === "analyze_video_url")?.outputSchema);
    const comparisonTool = tools.tools.find((tool) => tool.name === "compare_research_materials");
    assert.ok(comparisonTool?.outputSchema); assert.equal(comparisonTool.annotations?.readOnlyHint, true);
    assert.equal(comparisonTool.inputSchema.additionalProperties, false);
    const missingComparison = CallToolResultSchema.parse(await client.callTool({ name: "compare_research_materials", arguments: { question: "What claims do these materials share?", materials: [{ kind: "session", session_id: randomUUID() }, { kind: "session", session_id: randomUUID() }] } }));
    assert.equal(missingComparison.isError, true);
    const comparison = comparisonResultSchema.parse(missingComparison.structuredContent);
    assert.equal(comparison.status, "unavailable"); assert.equal(comparison.materials.length, 2);
    assert.equal(comparison.processing.model_calls, 0); assert.equal(comparison.source_independence, "not_established");
    assert.deepEqual(JSON.parse(textContent(missingComparison)), missingComparison.structuredContent);
    const discoveryTool = tools.tools.find((tool) => tool.name === "discover_bilibili_videos");
    assert.ok(discoveryTool?.outputSchema);
    assert.equal(discoveryTool.annotations?.readOnlyHint, true);
    assert.equal(discoveryTool.inputSchema.additionalProperties, false);
    assert.equal((discoveryTool.inputSchema.properties?.max_candidates as Record<string, unknown>).default, 10);
    assert.equal((discoveryTool.outputSchema.properties as Record<string, unknown>).evidence, undefined);
    const invalidDiscovery = CallToolResultSchema.parse(await client.callTool({ name: "discover_bilibili_videos", arguments: { question: "x".repeat(201) } }));
    assert.equal(invalidDiscovery.isError, true);
    const discovery = discoveryResultSchema.parse(invalidDiscovery.structuredContent);
    assert.equal(discovery.status, "unavailable"); assert.equal(discovery.errors[0].code, "INVALID_REQUEST");
    assert.equal(discovery.processing.queries_attempted, 0);
    assert.deepEqual(JSON.parse(textContent(invalidDiscovery)), invalidDiscovery.structuredContent);
    const extraDiscovery = CallToolResultSchema.parse(await client.callTool({ name: "discover_bilibili_videos", arguments: { question: "Find attention lectures", pages: 100 } }));
    assert.equal(extraDiscovery.isError, true);
    assert.match(textContent(extraDiscovery), /unrecognized|validation|unknown/i);
    const longTool = tools.tools.find((tool) => tool.name === "analyze_long_video_url");
    assert.ok(longTool?.outputSchema);
    assert.equal((longTool.inputSchema.properties?.segment_seconds as Record<string, unknown>).default, 600);
    assert.equal((longTool.inputSchema.properties?.save_session as Record<string, unknown>).default, true);
    assert.equal(longTool.annotations?.readOnlyHint, false);
    assert.equal(longTool.annotations?.destructiveHint, false);
    const resumeTool = tools.tools.find((tool) => tool.name === "resume_long_video_research");
    assert.ok(resumeTool?.outputSchema);
    assert.equal(resumeTool.annotations?.readOnlyHint, false);
    assert.equal(resumeTool.annotations?.destructiveHint, false);
    assert.equal(resumeTool.inputSchema.properties?.question, undefined);
    assert.equal(resumeTool.inputSchema.properties?.mode, undefined);
    const followUpTool = tools.tools.find((tool) => tool.name === "follow_up_long_video_research");
    assert.ok(followUpTool?.outputSchema);
    assert.equal(followUpTool.annotations?.readOnlyHint, false);
    assert.equal(followUpTool.annotations?.destructiveHint, false);
    assert.equal((followUpTool.inputSchema.properties?.mode as Record<string, unknown>).default, "language");
    assert.deepEqual((followUpTool.inputSchema.properties?.mode as Record<string, unknown>).enum, ["language", "multimodal"]);
    assert.equal(followUpTool.inputSchema.additionalProperties, false);
    assert.ok((followUpTool.outputSchema.properties as Record<string, unknown>).follow_up);
    assert.equal(tools.tools.find((tool) => tool.name === "get_research_session")?.annotations?.readOnlyHint, true);
    assert.ok(tools.tools.find((tool) => tool.name === "get_research_session")?.outputSchema);
    assert.equal(tools.tools.find((tool) => tool.name === "list_research_sessions")?.annotations?.readOnlyHint, true);
    assert.equal(tools.tools.find((tool) => tool.name === "delete_research_session")?.annotations?.destructiveHint, true);
    const longResponse = CallToolResultSchema.parse(await client.callTool({
      name: "analyze_long_video_url", arguments: { url: "https://example.com/video?token=fixture-private-token", question: "Which concepts are explained?", mode: "multimodal" },
    }));
    assert.equal(longResponse.isError, true);
    const longResult = longVideoResultSchema.parse(longResponse.structuredContent);
    assert.equal(longResult.status, "unavailable");
    assert.equal(longResult.errors[0].code, "UNSUPPORTED_PLATFORM");
    assert.deepEqual(longResult.segments, []);
    assert.doesNotMatch(JSON.stringify(longResponse), /fixture-private-token/);
    const transient = CallToolResultSchema.parse(await client.callTool({
      name: "analyze_long_video_url", arguments: { url: "https://example.com/video?token=fixture-private-token", question: "Which concepts are explained?", mode: "multimodal", save_session: false },
    }));
    assert.equal(transient.isError, true);
    assert.equal(longVideoResultSchema.parse(transient.structuredContent).errors[0].code, "UNSUPPORTED_PLATFORM");
    assert.doesNotMatch(JSON.stringify(transient), /fixture-private-token/);
    const list = CallToolResultSchema.parse(await client.callTool({ name: "list_research_sessions", arguments: {} }));
    assert.deepEqual(list.structuredContent, { sessions: [] });
    assert.deepEqual(await fs.readdir(directory), []);
    const unknown = randomUUID();
    for (const name of ["get_research_session", "resume_long_video_research", "delete_research_session"]) {
      const missing = CallToolResultSchema.parse(await client.callTool({ name, arguments: { session_id: unknown } }));
      assert.equal(missing.isError, true);
      assert.equal(JSON.parse(textContent(missing)).error.code, "SESSION_NOT_FOUND");
      const invalid = CallToolResultSchema.parse(await client.callTool({ name, arguments: { session_id: "../outside-session" } }));
      assert.equal(invalid.isError, true);
      assert.match(textContent(invalid), /validation|uuid|session_id/i);
    }
    const changedQuestion = CallToolResultSchema.parse(await client.callTool({ name: "resume_long_video_research", arguments: { session_id: unknown, question: "A different research question" } }));
    assert.equal(changedQuestion.isError, true);
    assert.match(textContent(changedQuestion), /unrecognized|question|unknown key/i);
    const missingFollowUp = CallToolResultSchema.parse(await client.callTool({ name: "follow_up_long_video_research", arguments: { session_id: unknown, question: "How do the mechanisms differ?" } }));
    assert.equal(missingFollowUp.isError, true);
    assert.equal(JSON.parse(textContent(missingFollowUp)).error.code, "SESSION_NOT_FOUND");
    for (const arguments_ of [
      { session_id: unknown, question: "How do the mechanisms differ?", mode: "vision" },
      { session_id: unknown, question: "How do the mechanisms differ?", language: "en" },
      { session_id: unknown, question: "How do the mechanisms differ?", start_seconds: 60 },
    ]) {
      const invalid = CallToolResultSchema.parse(await client.callTool({ name: "follow_up_long_video_research", arguments: arguments_ }));
      assert.equal(invalid.isError, true);
      assert.match(textContent(invalid), /validation|unrecognized|invalid/i);
    }
    const noteTool = tools.tools.find((tool) => tool.name === "analyze_xiaohongshu_note");
    assert.ok(noteTool?.outputSchema);
    assert.equal((noteTool.inputSchema.properties?.mode as Record<string, unknown>).default, "text");
    const response = CallToolResultSchema.parse(await client.callTool({
      name: "analyze_video_url",
      arguments: { url: "https://example.com/video", question: "What is shown?", mode: "vision" },
    }));
    assert.equal(response.isError, true);
    const result = response.structuredContent;
    assert.ok(result && typeof result === "object" && !Array.isArray(result));
    assert.equal(result.schema_version, "1.0");
    assert.equal(result.status, "unavailable");
    assert.deepEqual(result.evidence, []);
    assert.ok(Array.isArray(result.errors) && result.errors.length > 0);
    assert.equal((result.errors[0] as Record<string, unknown>).code, "UNSUPPORTED_PLATFORM");
    const text = response.content.find((item) => item.type === "text");
    assert.ok(text && text.type === "text");
    assert.deepEqual(JSON.parse(text.text), result);
    const ambiguousShare = CallToolResultSchema.parse(await client.callTool({
      name: "analyze_video_url",
      arguments: { url: "视频 https://xhslink.cn/o/one?xsec_token=fixture-private-token 另一个 https://xhslink.com/a/two", question: "What is shown?", mode: "vision" },
    }));
    assert.equal(ambiguousShare.isError, true);
    assert.equal((ambiguousShare.structuredContent?.errors as Array<Record<string, unknown>>)[0].code, "INVALID_URL");
    assert.doesNotMatch(JSON.stringify(ambiguousShare), /fixture-private-token/);
    const noteResponse = CallToolResultSchema.parse(await client.callTool({
      name: "analyze_xiaohongshu_note",
      arguments: {
        url: "https://xhslink.cn/o/one?xsec_token=fixture-private-token，另一个：https://xhslink.cn/o/two",
        question: "What does the author recommend?",
      },
    }));
    assert.equal(noteResponse.isError, true);
    assert.equal(noteResponse.structuredContent?.content_type, "unknown");
    assert.equal(noteResponse.structuredContent?.status, "unavailable");
    assert.equal(noteResponse.structuredContent?.result, null);
    assert.equal((noteResponse.structuredContent?.errors as Array<Record<string, unknown>>)[0].code, "INVALID_URL");
    assert.doesNotMatch(JSON.stringify(noteResponse), /fixture-private-token/);
  } finally {
    await client?.close();
    await fs.rm(directory, { recursive: true, force: true });
  }
});

test("stdio plans bounded follow-up actions without executing them and retains material failures", { timeout: 20_000 }, async () => {
  const directory = await fs.mkdtemp(join(tmpdir(), "catalyst-protocol-plan-"));
  let client: Client | undefined;
  try {
    client = await connect(directory, "legacy-research");
    const tools = await client.listTools(), tool = tools.tools.find((item) => item.name === "plan_research_followup");
    assert.ok(tool?.outputSchema);
    assert.equal(tool.annotations?.readOnlyHint, true); assert.equal(tool.annotations?.openWorldHint, false);
    assert.equal(tool.inputSchema.additionalProperties, false);
    for (const [name, value] of Object.entries({
      evidence_requirement: "original", coverage_target: "requested", max_actions: 3, max_sources: 2, max_rounds: 2,
      round: 1, attempted_action_keys: [], video_window_seconds: 180, note_pages_per_action: 4,
      action_timeout_seconds: 240, planning_timeout_seconds: 10,
    })) assert.deepEqual((tool.inputSchema.properties?.[name] as Record<string, unknown>).default, value);

    const question = "Which attention mechanism is explained?", url = "https://www.bilibili.com/video/BV1DTxXzUEvW/?p=17";
    const material: ResearchResult = {
      schema_version: "1.0", status: "partial",
      video: { platform: "bilibili", id: "BV1DTxXzUEvW", partId: "38253823575", sourceUrl: `${url}&token=fixture-private-token`, canonicalUrl: url, title: "Attention lesson", durationSeconds: 120 },
      request: { url, question, mode: "language", startSeconds: 0, endSeconds: 15 },
      capabilities: { metadata: { status: "available" }, captions: { status: "absent" }, media: { status: "available" }, comments: { status: "disabled" } },
      evidence: [{ id: "asr:1", kind: "asr", source: { platform: "bilibili", video_id: "BV1DTxXzUEvW", part_id: "38253823575", url, origin: "fixture" }, time_range: { start_seconds: 0, end_seconds: 15 }, time_basis: "source", precision: "requested_window", content: "The lesson explains sparse attention.", limitations: [] }],
      findings: [], analysis: "OLD_FINAL_ANSWER", warnings: [], errors: [],
      processing: { duration_ms: 0, stage_durations_ms: {}, provider: "fixture", usage: null },
    };
    const arguments_ = { question, materials: [{ kind: "video", result: material }] };
    const callPlan = async (arguments__: Record<string, unknown>) => {
      const response = CallToolResultSchema.parse(await client!.callTool({ name: "plan_research_followup", arguments: arguments__ }));
      const plan = followupPlanResultSchema.parse(response.structuredContent);
      assert.deepEqual(JSON.parse(textContent(response)), response.structuredContent);
      assert.equal(plan.processing.model_calls, 0); assert.equal(plan.processing.executed_actions, 0);
      assert.doesNotMatch(JSON.stringify(response), /fixture-private-token|OLD_FINAL_ANSWER/);
      return { response, plan };
    };
    const original = await callPlan(arguments_);
    assert.notEqual(original.response.isError, true); assert.equal(original.plan.status, "stopped");
    assert.equal(original.plan.stop_reason, "no_actionable_gaps"); assert.deepEqual(original.plan.next_actions, []);
    assert.equal(original.plan.materials[0].source_status, "partial");
    assert.deepEqual(original.plan.budget, { max_actions: 3, max_sources: 2, max_rounds: 2, round: 1, deferred_gaps: 0 });

    const extendedArguments = {
      ...arguments_, evidence_requirement: "language", coverage_target: "source", max_actions: 1, max_sources: 1,
      max_rounds: 3, round: 2, video_window_seconds: 30, note_pages_per_action: 6,
      action_timeout_seconds: 45, planning_timeout_seconds: 4,
    };
    const extended = await callPlan(extendedArguments);
    assert.notEqual(extended.response.isError, true); assert.equal(extended.plan.status, "planned");
    assert.equal(extended.plan.stop_reason, "actions_available"); assert.equal(extended.plan.next_actions.length, 1);
    assert.deepEqual(extended.plan.budget, { max_actions: 1, max_sources: 1, max_rounds: 3, round: 2, deferred_gaps: 0 });
    const action = extended.plan.next_actions[0];
    assert.equal(action.tool, "analyze_video_url");
    assert.deepEqual(action.arguments, { url, question, mode: "language", include_comments: false, start_seconds: 15, end_seconds: 45, timeout_seconds: 45 });
    assert.match(action.key, /^[a-f\d]{64}$/);
    assert.ok(action.gap_ids.every((id) => extended.plan.gaps.some((gap) => gap.id === id && gap.kind === "scope_extension")));
    const attempted = await callPlan({ ...extendedArguments, round: 3, action_timeout_seconds: 60, attempted_action_keys: [action.key] });
    assert.equal(attempted.plan.stop_reason, "history_exhausted"); assert.deepEqual(attempted.plan.next_actions, []);
    assert.ok(attempted.plan.gaps.some((gap) => gap.state === "previously_attempted"));
    const exhausted = await callPlan({ ...extendedArguments, round: 4 });
    assert.equal(exhausted.plan.stop_reason, "budget_exhausted"); assert.deepEqual(exhausted.plan.materials, []);

    for (const input of [{ kind: "video", result: {} }, { kind: "session", session_id: randomUUID() }]) {
      const failed = await callPlan({ question, materials: [input] });
      assert.notEqual(failed.response.isError, true); assert.equal(failed.plan.status, "stopped");
      assert.equal(failed.plan.stop_reason, "blocked"); assert.deepEqual(failed.plan.next_actions, []);
      assert.equal(failed.plan.materials[0].eligible, false); assert.ok(failed.plan.materials[0].errors.length);
      assert.ok(failed.plan.gaps.some((gap) => gap.kind === "invalid_material" && gap.state === "needs_selection"));
      if (input.kind === "session") assert.ok(failed.plan.materials[0].errors.some((error) => error.code === "SESSION_NOT_FOUND"));
    }
    for (const invalidArguments of [
      { ...arguments_, maxActions: 1 }, { ...arguments_, max_actions: 0 },
      { ...arguments_, materials: [] }, { ...arguments_, evidence_requirement: "text" },
    ]) {
      const response = CallToolResultSchema.parse(await client.callTool({ name: "plan_research_followup", arguments: invalidArguments }));
      assert.equal(response.isError, true); assert.match(textContent(response), /validation|unrecognized|invalid|too small/i);
    }
    assert.deepEqual(await fs.readdir(directory), []);
  } finally {
    await client?.close();
    await fs.rm(directory, { recursive: true, force: true });
  }
});

test("a new stdio process reads, lists and deletes an independent follow-up with lineage and source citations without provider calls", { timeout: 20_000 }, async () => {
  const directory = await fs.mkdtemp(join(tmpdir(), "catalyst-protocol-session-"));
  let client: Client | undefined;
  try {
    const url = "https://www.bilibili.com/video/BV1DTxXzUEvW/?p=17";
    const request = { url, question: "Which mechanisms are explained?", mode: "language" as const, segmentSeconds: 120, maxDetailWindows: 0 };
    let analysisCalls = 0;
    const research = await researchLongVideo(request, {
      resolve: async () => ({
        video: { platform: "bilibili", id: "BV1DTxXzUEvW", partId: "38253823575", sourceUrl: url, canonicalUrl: url, title: "Selected part17", durationSeconds: 120 },
        captions: { status: "available", kind: "manual", language: "en", cues: [{ start: 0, end: 120, content: "The source explains sparse self-attention." }] },
        comments: { status: "disabled", items: [] },
        capabilities: { metadata: { status: "available" }, captions: { status: "available" }, media: { status: "not_requested" }, comments: { status: "disabled" } }, warnings: [],
      }),
      acquireWindow: async () => { throw new Error("Caption fixture must not acquire media."); },
      transcribe: async () => { throw new Error("Caption fixture must not use ASR."); },
      analyzeText: async () => {
        analysisCalls++;
        return JSON.stringify({ analysis: "The source discusses sparse self-attention.", findings: [{ statement: "Sparse self-attention is explained.", evidence_ids: ["overview:1:source"], limitations: ["Fixture interpretation"] }], relevance_score: 1 });
      },
    });
    assert.equal(research.status, "complete"); assert.equal(analysisCalls, 2);
    const store = new ResearchSessionStore(directory), id = store.newId(), now = new Date().toISOString();
    research.follow_up = { parent_session_id: store.newId(), parent_revision: 4, reused_evidence_ids: ["overview:1:source"] };
    research.session = { id, revision: 1, created_at: now, updated_at: now, reused_segments: 0, processed_segments: 1 };
    const saved: ResearchSessionRecord = { schema_version: "1", id, revision: 1, created_at: now, updated_at: now, compatibility: "protocol-fixture", request: research.request, result: research };
    await store.withLock(id, () => store.save(saved, null));
    client = await connect(directory);
    const listed = CallToolResultSchema.parse(await client.callTool({ name: "list_research_sessions", arguments: {} }));
    const sessions = listed.structuredContent?.sessions as Array<Record<string, unknown>>;
    assert.equal(sessions.length, 1); assert.equal(sessions[0].id, id); assert.equal(sessions[0].completed_segments, 1);
    assert.equal(sessions[0].question, request.question); assert.equal(sessions[0].parent_session_id, research.follow_up.parent_session_id); assert.equal(sessions[0].parent_revision, 4);
    const response = CallToolResultSchema.parse(await client.callTool({ name: "get_research_session", arguments: { session_id: id } }));
    assert.notEqual(response.isError, true);
    const restored = longVideoResultSchema.parse(response.structuredContent);
    assert.equal(restored.session?.id, id); assert.equal(restored.session?.revision, 1);
    assert.deepEqual(restored.follow_up, research.follow_up);
    assert.equal(restored.video?.partId, "38253823575");
    assert.deepEqual(restored.coverage, research.coverage);
    assert.deepEqual(restored.evidence, research.evidence);
    assert.deepEqual(restored.findings, research.findings);
    assert.deepEqual(JSON.parse(textContent(response)), response.structuredContent);
    const deleted = CallToolResultSchema.parse(await client.callTool({ name: "delete_research_session", arguments: { session_id: id } }));
    assert.deepEqual(deleted.structuredContent, { session_id: id, deleted: true });
    const empty = CallToolResultSchema.parse(await client.callTool({ name: "list_research_sessions", arguments: {} }));
    assert.deepEqual(empty.structuredContent, { sessions: [] });
    assert.deepEqual(await fs.readdir(directory), []);
  } finally {
    await client?.close();
    await fs.rm(directory, { recursive: true, force: true });
  }
});

const sectionTestDownloader = process.env.CATALYST_TEST_SECTION_YTDLP;
test("compiled MCP acquires and resumes verified nonzero HTTPS sections on macOS", {
  timeout: 60_000,
  skip: process.platform !== "darwin" || !sectionTestDownloader ? "requires macOS and CATALYST_TEST_SECTION_YTDLP" : false,
}, async (t) => {
  const directory = await fs.mkdtemp(join(tmpdir(), "catalyst-mcp-https-"));
  const work = join(directory, "tmp");
  const ca = join(directory, "fixture-ca.pem"), source = join(directory, "source.mp4");
  const hook = join(directory, "fixture.mjs"), wrapper = join(directory, "downloader.mjs");
  const trace = join(directory, "trace.jsonl");
  const ffmpeg = createRequire(import.meta.url)("ffmpeg-static") as string;
  const windows = [{start_seconds:10,end_seconds:130}, {start_seconds:130,end_seconds:250}, {start_seconds:250,end_seconds:370}];
  let client: Client | undefined, server: ReturnType<typeof createHttpsServer> | undefined;
  try {
    await fs.mkdir(work);
    // The private key of this synthetic identity stays in memory.
    const { stdout: pem } = await promisify(execFile)("/usr/bin/openssl", [
      "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1", "-subj", "/CN=localhost",
      "-addext", "subjectAltName=DNS:localhost,IP:127.0.0.1", "-addext", "extendedKeyUsage=serverAuth",
      "-addext", "keyUsage=digitalSignature,keyEncipherment,keyCertSign", "-keyout", "/dev/stdout",
    ]);
    const cert = pem.match(/-----BEGIN CERTIFICATE-----[^]*?-----END CERTIFICATE-----/)?.[0];
    const key = pem.match(/-----BEGIN [A-Z ]*PRIVATE KEY-----[^]*?-----END [A-Z ]*PRIVATE KEY-----/)?.[0];
    assert.ok(cert && key);
    await fs.writeFile(ca, cert);
    await runProcess(ffmpeg, [
      "-loglevel", "error", "-f", "lavfi", "-i", "color=blue:size=160x90:rate=5",
      "-f", "lavfi", "-i", "anullsrc=r=16000:cl=mono", "-t", "372", "-c:v", "libx264",
      "-g", "10", "-c:a", "aac", "-movflags", "+faststart", source,
    ], { timeout: 10_000 });
    const media = await fs.readFile(source);
    server = createHttpsServer({ key, cert }, (req, res) => {
      const range = req.headers.range?.match(/^bytes=(\d+)-(\d*)$/);
      const start = Number(range?.[1] || 0);
      const end = Math.min(Number(range?.[2] || media.length - 1), media.length - 1);
      res.writeHead(range ? 206 : 200, {
        "Content-Length": end - start + 1, "Content-Type": "video/mp4", "Accept-Ranges": "bytes",
        ...(range ? { "Content-Range": "bytes " + start + "-" + end + "/" + media.length } : {}),
      });
      res.end(req.method === "HEAD" ? undefined : media.subarray(start, end + 1));
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const { port } = server.address() as AddressInfo;
    const infoJson = join(directory, "source-info.json");
    const fixtureUrl = "https://localhost:"+port+"/fixture.mp4";
    await fs.writeFile(infoJson, JSON.stringify({
      id:"fixture", title:"Synthetic source", duration:372, webpage_url:fixtureUrl,
      formats:[{format_id:"fixture",url:fixtureUrl,protocol:"https",ext:"mp4",width:160,height:90,fps:5,vcodec:"h264",acodec:"aac"}],
    }));
    await fs.writeFile(wrapper, String.raw`
import { spawnSync } from "node:child_process";
import { appendFileSync } from "node:fs";
const args = process.argv.slice(2);
const index = args.indexOf("--download-sections");
const section = index >= 0 ? args[index+1] : null;
const caUrl = args.find(arg => arg.startsWith("ffmpeg_i:"))?.match(/http:\/\/127\.0\.0\.1:[^']+/)?.[0];
const probe = args.includes("--skip-download");
const target = process.env.CATALYST_TEST_FIXTURE_URL;
if (args.includes("--cookies") || args.includes("--cookies-from-browser") || !target.startsWith("https://localhost:")) {
  throw new Error("Unexpected downloader inputs");
}
const result = section && section === process.env.CATALYST_TEST_FAIL_SECTION
  ? {stdout:"", stderr:"ERROR: simulated 503 acquisition failure", status:1}
  : spawnSync(process.env.CATALYST_TEST_REAL_DOWNLOADER, [...args.slice(0,-2), "--load-info-json", process.env.CATALYST_TEST_FIXTURE_INFO], {encoding:"utf8", maxBuffer:16*1024*1024,
      env:{...process.env, SSL_CERT_FILE:process.env.CATALYST_TEST_FIXTURE_CA}});
appendFileSync(process.env.CATALYST_TEST_FIXTURE_TRACE, JSON.stringify({kind:probe?"probe":section?"section":"ordinary", section, caOrigin:caUrl ? new URL(caUrl).origin : undefined, exit:result.status,
  blockedFile:/Protocol 'file' not on whitelist/.test(result.stderr || ""),
  tlsFailure:/Unable to negotiate TLS\/SSL session|certificate verify failed/i.test(result.stderr || "")})+"\n");
process.stdout.write(result.stdout || "");
process.stderr.write(result.stderr || "");
process.exitCode = result.status ?? 1;
`);
    await fs.writeFile(hook, String.raw`
import { appendFileSync } from "node:fs";
const record = value => appendFileSync(process.env.CATALYST_TEST_FIXTURE_TRACE, JSON.stringify(value)+"\n");
const json = value => new Response(JSON.stringify(value), {headers:{"Content-Type":"application/json"}});
globalThis.fetch = async (input, init = {}) => {
  const url = new URL(typeof input === "string" ? input : input.url ?? input.toString());
  if (url.hostname === "api.bilibili.com" && url.pathname === "/x/web-interface/view") {
    return json({code:0,data:{aid:1,cid:2,title:"Synthetic color",desc:"Synthetic test source",duration:372,owner:{name:"Fixture",mid:1},pubdate:1,tname:"Other",stat:{},pages:[{cid:2,duration:372,part:"Synthetic source"}]}});
  }
  if (url.hostname === "api.bilibili.com" && url.pathname === "/x/tag/archive/tags") return json({code:0,data:[]});
  if (url.hostname === "api.bilibili.com" && url.pathname === "/x/player/v2") return json({code:0,data:{subtitle:{subtitles:[]}}});
  if (url.hostname === "provider.fixture" && url.pathname.endsWith("/audio/asr/sse")) {
    record({kind:"asr"});
    return new Response('data: {"type":"transcript.text.done","text":"Synthetic ASR fixture."}\n\n');
  }
  if (url.hostname === "provider.fixture" && url.pathname.endsWith("/chat/completions")) {
    const content = JSON.parse(init.body).messages[0].content;
    const prompt = Array.isArray(content) ? content.find(part => part.type === "text").text : content;
    const synthesis = prompt.includes("SYNTHESIS:");
    const marker = synthesis || !prompt.includes("PRIMARY EVIDENCE:\n\n") ? "EVIDENCE:\n\n" : "PRIMARY EVIDENCE:\n\n";
    const primary = JSON.parse(prompt.slice(prompt.lastIndexOf(marker) + marker.length)).filter(item=>item.kind!=="metadata");
    record({kind:synthesis?"synthesis":content.some?.(part=>part.type==="video_url")?"vision":"language", ids:primary.map(item=>item.id)});
    const findings = primary.map(item=>({statement:"Observation for "+item.id,evidence_ids:[item.id],limitations:["Synthetic fixture"]}));
    return json({choices:[{message:{content:JSON.stringify({analysis:"Fixture answer",findings,relevance_score:1})}}]});
  }
  throw new Error("Unexpected fixture request "+url.hostname+url.pathname);
};
`);
    const env = {
      TMPDIR:work, CATALYST_TASK_DIR:join(directory,"tasks"), FFMPEG_PATH:ffmpeg,
      YTDLP_PATH:wrapper, YTDLP_PYTHON:process.execPath, BILIBILI_COOKIES_FILE:"", BILIBILI_COOKIES_FROM_BROWSER:"",
      // The media hostname is already exempt. The CA endpoint must also bypass this proxy.
      NODE_EXTRA_CA_CERTS:ca, NODE_USE_SYSTEM_CA:"",
      http_proxy:"http://127.0.0.1:1", HTTP_PROXY:"http://127.0.0.1:1",
      https_proxy:"http://127.0.0.1:1", HTTPS_PROXY:"http://127.0.0.1:1",
      no_proxy:"localhost", NO_PROXY:"localhost",
      CATALYST_TEST_REAL_DOWNLOADER:sectionTestDownloader!, CATALYST_TEST_FIXTURE_URL:fixtureUrl, CATALYST_TEST_FIXTURE_INFO:infoJson,
      CATALYST_TEST_FIXTURE_CA:ca, CATALYST_TEST_FIXTURE_TRACE:trace,
      CODEX_VIDEO_PROVIDER:"stepfun", STEPFUN_BASE_URL:"https://provider.fixture/step_plan/v1", STEPFUN_API_KEY:"synthetic-fixture",
    };
    const connectFixture = (extra: Record<string,string> = {}) => connect(join(directory,"sessions"),"index",{
      hook, compiled:true,
      compiledEntry:process.env.CATALYST_TEST_SECTION_DFSC === "1" ? "plugins/catalyst/runtime/dist/index.js" : undefined,
      env:{...env,...extra},
    });
    async function calls() {
      return (await fs.readFile(trace,"utf8")).trim().split("\n").map(line=>JSON.parse(line) as {
        kind: string; section?: string; caOrigin?: string; exit?: number; tlsFailure?: boolean; blockedFile?: boolean; ids?: string[];
      });
    }
    const request = {url:"https://www.bilibili.com/video/BV1DTxXzUEvW/", question:"Describe the synthetic source",
      language:"en", start_seconds:10, end_seconds:130, timeout_seconds:25, include_comments:false};
    client = await connectFixture({CATALYST_TEST_FAIL_SECTION:"*130-250"});
    const ordinary = researchResultSchema.parse((await client.callTool({name:"analyze_video_url",arguments:{...request,mode:"language"}})).structuredContent);
    assert.equal(ordinary.status,"complete",JSON.stringify(ordinary.errors));
    assert.deepEqual(ordinary.evidence.filter(e=>e.kind==="asr").map(e=>e.time_range),[windows[0]]);
    assert.deepEqual(ordinary.evidence.filter(e=>e.kind==="multimodal" || e.kind==="visual"),[]);
    assert.deepEqual(await fs.readdir(work), []);
    const long = {...request,mode:"multimodal",segment_seconds:120,max_detail_windows:0,window_timeout_seconds:15};
    const partial = longVideoResultSchema.parse((await client.callTool({name:"analyze_long_video_url",arguments:{...long,end_seconds:370}})).structuredContent);
    assert.equal(partial.status,"partial",JSON.stringify(partial.errors.map(e=>({code:e.code,stage:e.stage,blockedFile:/not on whitelist/.test(e.message),message:e.message}))));
    assert.deepEqual(partial.segments.map(s=>s.status),["complete","failed","complete"]);
    assert.deepEqual(partial.coverage.unreviewed,[windows[1]]);
    assert.deepEqual(partial.errors.map(({code,stage})=>({code,stage})),[{code:"ACQUISITION_FAILED",stage:"overview:2/overview_acquire"}]);
    assert.ok(partial.session);
    assert.deepEqual(await fs.readdir(work), []);
    const before = await calls();
    assert.deepEqual(before.filter(e=>e.kind==="ordinary").map(e=>e.exit),[0]);
    assert.deepEqual(before.filter(e=>e.kind==="section"&&e.exit===0).map(e=>e.section),["*10-130","*250-370"]);
    assert.deepEqual(before.filter(e=>e.blockedFile).map(e=>e.section),["*10-130","*250-370"]);
    assert.equal(before.filter(e=>e.kind==="asr").length,3);
    assert.equal(before.filter(e=>e.kind==="vision").length,2);
    t.diagnostic("ordinary ASR covered 10–130 s; FFmpeg section exit 1 (file whitelist) recovered on both successful intervals");
    await client.close();
    client = await connectFixture();
    const result = longVideoResultSchema.parse((await client.callTool({name:"resume_long_video_research",arguments:{
      session_id:partial.session.id,timeout_seconds:25,window_timeout_seconds:15,
    }})).structuredContent);
    assert.equal(result.status,"complete",JSON.stringify(result.errors));
    assert.deepEqual(result.coverage.overview,windows);
    assert.deepEqual(result.coverage.unreviewed,[]);
    assert.equal(result.session?.reused_segments,2);
    assert.equal(result.session?.processed_segments,1);
    assert.deepEqual([result.segments[0],result.segments[2]], [partial.segments[0],partial.segments[2]]);
    for(const kind of ["asr","multimodal"]) {
      const evidence = result.evidence.filter(e=>e.kind===kind);
      assert.deepEqual(evidence.map(e=>e.time_range).sort((a,b)=>a!.start_seconds-b!.start_seconds),windows);
      assert.ok(evidence.every(e=>e.precision==="requested_window"));
    }
    const extra = (await calls()).slice(before.length);
    assert.deepEqual(extra.filter(e=>e.kind==="section").map(e=>[e.section,e.exit]),[["*130-250",1],["*130-250",0]]);
    assert.deepEqual(extra.filter(e=>e.kind==="asr"||e.kind==="vision").map(e=>e.kind),["asr","vision"]);
    assert.deepEqual(extra.filter(e=>e.kind==="synthesis").flatMap(e=>e.ids ?? []).sort(),
      ["overview:1:asr","overview:1:source","overview:2:asr","overview:2:source","overview:3:asr","overview:3:source"]);
    assert.deepEqual(await fs.readdir(work), []);
    async function assertCaListenersClosed(events: Awaited<ReturnType<typeof calls>>) {
      const urls = events.flatMap(event => event.caOrigin ?? []);
      assert.ok(urls.length);
      for (const url of urls) {
        await assert.rejects(fetch(url, { signal: AbortSignal.timeout(1000) }),
          (error: Error) => (error.cause as NodeJS.ErrnoException | undefined)?.code === "ECONNREFUSED");
      }
    }
    await assertCaListenersClosed([...before,...extra]);
    t.diagnostic("fresh MCP process retried only 130–250 s, issued one ASR call and one visual analysis, and synthesized all three windows");
    await client.close();
    client = await connectFixture({NODE_EXTRA_CA_CERTS:""});
    const untrusted = longVideoResultSchema.parse((await client.callTool({name:"analyze_long_video_url",arguments:long})).structuredContent);
    assert.equal(untrusted.status,"unavailable");
    assert.deepEqual(untrusted.coverage.unreviewed,[windows[0]]);
    assert.ok(untrusted.errors.some(e=>e.stage==="overview:1/overview_acquire"));
    const lastCalls = (await calls()).slice(before.length+extra.length);
    assert.ok(lastCalls.some(e=>e.tlsFailure));
    assert.ok(lastCalls.filter(e=>e.kind==="section").every(e=>e.exit===1));
    assert.ok(lastCalls.every(e=>!["asr","vision","synthesis"].includes(e.kind)));
    await assertCaListenersClosed(lastCalls);
    assert.deepEqual(await fs.readdir(work), []);
    t.diagnostic("FFmpeg rejected the untrusted certificate and left the window uncovered");
  } finally {
    await client?.close();
    if (server) {
      server.closeAllConnections();
      await new Promise<void>(resolve=>server!.close(()=>resolve()));
    }
    await fs.rm(directory,{recursive:true,force:true});
  }
});
