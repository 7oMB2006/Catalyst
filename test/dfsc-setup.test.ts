import assert from "node:assert/strict";
import { createHmac, randomBytes } from "node:crypto";
import type { IncomingMessage } from "node:http";
import test from "node:test";
import { dfscConfiguration, dfscReaderConfiguration } from "../src/setup/dfsc.js";
import { DfscTickets } from "../src/setup/dfsc-ticket.js";

test("DFSC entry verifies the parent proof and redeems each ticket once", () => {
  const instance = "11111111-2222-4333-8444-555555555555", port = 8878, key = randomBytes(32);
  const tickets = new DfscTickets(instance, port, key.toString("base64url"));
  const sign = (...data: unknown[]) => createHmac("sha256", key)
    .update(JSON.stringify(["local-ticket-v1", ...data])).digest("base64url");
  const at = Date.now(), nonce = randomBytes(32).toString("base64url");
  const body = { at, nonce, proof: sign("issue", instance, port, nonce, at) };
  const request = (headers = {}) => ({ headers }) as IncomingMessage;
  assert.throws(() => tickets.issue(request({ origin: "http://127.0.0.1:8878" }), body), /open Catalyst/i);
  assert.throws(() => tickets.issue(request(), { ...body, proof: sign("issue", instance, port + 1, nonce, at) }), /open Catalyst/i);
  const result = tickets.issue(request(), body);
  assert.equal(result.proof, sign("issued", nonce, result.ticket));
  assert.equal(tickets.permits(result.ticket), false);
  assert.throws(() => tickets.issue(request(), body), /open Catalyst/i);
  assert.ok(tickets.permits(tickets.redeem(result).session));
  assert.throws(() => tickets.redeem(result), /open Catalyst/i);
});

test("DFSC setup writes only mapped fields and never reads back a key", async () => {
  let write: unknown;
  const configuration = dfscConfiguration(async body => {
    if (body) write = body;
    return { revision: "first", values: { provider: "stepfun", stepfun_base_url: "https://api.stepfun.com/v1" },
      hasSecret: { stepfun_api_key: true } };
  }, async () => ({}));
  const state = await configuration.read();
  assert.equal(state.values.CODEX_VIDEO_PROVIDER, "stepfun");
  assert.equal(state.configured.STEPFUN_API_KEY, true);
  assert.equal(state.values.STEPFUN_API_KEY, undefined);
  await assert.rejects(configuration.save("old", { STEPFUN_VIDEO_MODEL: "new" }), /更改/);
  await assert.rejects(configuration.save("first", { UNRELATED_HOST_PATH: "new" }), /not editable/);
  await assert.rejects(configuration.save("first", { STEPFUN_BASE_URL: "https://example.test/v1" }), /Key/);
  assert.equal(write, undefined);
  await configuration.save("first", { STEPFUN_BASE_URL: "https://example.test/v1", STEPFUN_API_KEY: "fixture",
    BILIBILI_COOKIES_FILE: "C:/fixture/cookies.txt", BILIBILI_COOKIES_FROM_BROWSER: "",
    FFMPEG_PATH: "C:/fixture/ffmpeg.exe", YOUTUBE_COOKIES_FILE: "C:/fixture/youtube.txt" });
  assert.deepEqual(write, { revision: "first", secrets: { stepfun_api_key: { action: "replace", value: "fixture" } },
    values: { stepfun_base_url: "https://example.test/v1", bilibili_cookies_file: "C:/fixture/cookies.txt",
      ffmpeg_path: "C:/fixture/ffmpeg.exe", youtube_cookies_file: "C:/fixture/youtube.txt" } });
});

test("DFSC setup keeps source selection revisions separate from saved settings", async () => {
  let write: unknown;
  const configuration = dfscConfiguration(async body => {
    if (body) write = body;
    return { revision: "saved", values: {}, hasSecret: {}, routing: { revision: "selection" } };
  }, async () => ({}));
  const route = { models: { "model.text": "step-3.7-flash" }, independentCapabilities: [], accountRevision: "fixture" };
  await assert.rejects(configuration.save("saved", {}, { ...route, selection: "old" }), /重新打开/);
  assert.equal(write, undefined);
  await configuration.save("saved", {}, { ...route, selection: "selection" });
  assert.deepEqual(write, { revision: "saved", selection: "selection", values: {}, secrets: {}, routing: route });
});

test("current DFSC managed WebUI reads configuration without the obsolete settings IPC", async () => {
  const configuration = dfscReaderConfiguration(async () => ({
    revision: "current",
    values: { provider: "stepfun", stepfun_video_model: "step-5" },
    secrets: { stepfun_api_key: { action: "replace", value: "private-fixture" } },
  }), async () => ({}));
  const state = await configuration.read();
  assert.equal(state.readOnly, true);
  assert.equal(state.values.STEPFUN_VIDEO_MODEL, "step-5");
  assert.equal(state.configured.STEPFUN_API_KEY, true);
  assert.equal(state.values.STEPFUN_API_KEY, undefined);
  await assert.rejects(configuration.save("current", { STEPFUN_VIDEO_MODEL: "step-5-preview" }), /只读/);
});
