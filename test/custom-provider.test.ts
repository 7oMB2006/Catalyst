import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import {
  analyzeImagesWithProvider,
  analyzeMediaWithProvider,
  analyzeTextWithProvider,
  redactSensitiveText,
  transcribeAudioWithProvider,
} from "../src/video-analysis.js";
import { configuredVideoModel, runWithProviderSnapshot } from "../src/provider-config.js";
import { sanitizeResearchSnapshot } from "../src/research-sessions.js";
import { safeDiagnostic } from "../src/acquisition.js";

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j6S8AAAAASUVORK5CYII=", "base64");

async function withEnv<T>(settings: Record<string, string | undefined>, action: () => Promise<T>): Promise<T> {
  const previous = Object.fromEntries(Object.keys(settings).map((key) => [key, process.env[key]]));
  try {
    for (const [key, value] of Object.entries(settings)) value === undefined ? delete process.env[key] : process.env[key] = value;
    return await action();
  } finally {
    for (const [key, value] of Object.entries(previous)) value === undefined ? delete process.env[key] : process.env[key] = value;
  }
}

async function temporaryFile(name: string, bytes: Buffer): Promise<{ directory: string; filename: string }> {
  const directory = await fs.mkdtemp(path.join(tmpdir(), "catalyst-custom-provider-"));
  const filename = path.join(directory, name);
  await fs.writeFile(filename, bytes);
  return { directory, filename };
}

test("custom provider uses the configured base URL and reading model with optional authentication", async () => {
  const originalFetch = globalThis.fetch;
  const calls: Array<{ url: string; authorization: string | null; model: string }> = [];
  try {
    await withEnv({
      CODEX_VIDEO_PROVIDER: "custom",
      CUSTOM_BASE_URL: "http://127.0.0.1:9/v1///",
      CUSTOM_API_KEY: "custom-fixture-secret",
      CUSTOM_VIDEO_MODEL: "fixture-reader",
      CUSTOM_ASR_MODEL: "fixture-asr",
    }, async () => {
      globalThis.fetch = (async (input, init) => {
        const body = JSON.parse(String(init?.body));
        calls.push({ url: String(input), authorization: new Headers(init?.headers).get("authorization"), model: body.model });
        return Response.json({ choices: [{ message: { content: "custom response" } }] });
      }) as typeof fetch;
      assert.equal(await analyzeTextWithProvider("Read this"), "custom response");
      delete process.env.CUSTOM_API_KEY;
      assert.equal(await analyzeTextWithProvider("Read this without a key"), "custom response");
    });
    assert.deepEqual(calls, [
      { url: "http://127.0.0.1:9/v1/chat/completions", authorization: "Bearer custom-fixture-secret", model: "fixture-reader" },
      { url: "http://127.0.0.1:9/v1/chat/completions", authorization: null, model: "fixture-reader" },
    ]);
  } finally { globalThis.fetch = originalFetch; }
});

test("custom provider sends inline images and native JSON schema when requested", async () => {
  const file = await temporaryFile("page.png", PNG);
  const originalFetch = globalThis.fetch;
  const schema = { type: "object", properties: { observations: { type: "array", items: { type: "string" } } }, required: ["observations"], additionalProperties: false };
  try {
    await withEnv({ CODEX_VIDEO_PROVIDER: "custom", CUSTOM_BASE_URL: "https://provider.fixture/v1", CUSTOM_VIDEO_MODEL: "fixture-vision", CUSTOM_ASR_MODEL: "fixture-asr" }, async () => {
      globalThis.fetch = (async (input, init) => {
        assert.equal(String(input), "https://provider.fixture/v1/chat/completions");
        const body = JSON.parse(String(init?.body));
        assert.equal(body.model, "fixture-vision");
        assert.deepEqual(body.response_format, { type: "json_schema", json_schema: { name: "image_response", strict: true, schema } });
        assert.equal(body.messages[0].content[1].type, "image_url");
        assert.match(body.messages[0].content[1].image_url.url, /^data:image\/png;base64,/);
        return Response.json({ choices: [{ message: { content: '{"observations":["visible"]}' } }] });
      }) as typeof fetch;
      assert.equal(await analyzeImagesWithProvider([file.filename], "Return JSON", { responseJsonSchema: schema }), '{"observations":["visible"]}');
    });
  } finally { globalThis.fetch = originalFetch; await fs.rm(file.directory, { recursive: true, force: true }); }
});

test("custom provider sends the configured ASR model through OpenAI-compatible multipart transcription", async () => {
  const file = await temporaryFile("sample.wav", Buffer.from("fixture audio"));
  const originalFetch = globalThis.fetch;
  try {
    await withEnv({ CODEX_VIDEO_PROVIDER: "custom", CUSTOM_BASE_URL: "http://localhost:1234/v1", CUSTOM_VIDEO_MODEL: "fixture-reader", CUSTOM_ASR_MODEL: "fixture-asr" }, async () => {
      globalThis.fetch = (async (input, init) => {
        assert.equal(String(input), "http://localhost:1234/v1/audio/transcriptions");
        assert.equal(init?.method, "POST");
        assert.ok(init?.body instanceof FormData);
        assert.equal(init.body.get("model"), "fixture-asr");
        assert.equal(init.body.get("language"), "en");
        assert.equal(init.body.get("response_format"), "json");
        const upload = init.body.get("file");
        assert.ok(upload instanceof Blob);
        assert.equal((upload as File).name, "sample.wav");
        return Response.json({ text: "fixture transcript" });
      }) as typeof fetch;
      assert.equal(await transcribeAudioWithProvider(file.filename, { language: "en" }), "fixture transcript");
    });
  } finally { globalThis.fetch = originalFetch; await fs.rm(file.directory, { recursive: true, force: true }); }
});

test("custom provider sends video as an inline data URL to the configured reading model", async () => {
  const file = await temporaryFile("sample.mp4", Buffer.from("fixture video"));
  const originalFetch = globalThis.fetch;
  try {
    await withEnv({ CODEX_VIDEO_PROVIDER: "custom", CUSTOM_BASE_URL: "https://provider.fixture/v1", CUSTOM_VIDEO_MODEL: "fixture-video", CUSTOM_ASR_MODEL: "fixture-asr" }, async () => {
      globalThis.fetch = (async (input, init) => {
        assert.equal(String(input), "https://provider.fixture/v1/chat/completions");
        const body = JSON.parse(String(init?.body));
        assert.equal(body.model, "fixture-video");
        assert.equal(body.messages[0].content[0].type, "video_url");
        assert.match(body.messages[0].content[0].video_url.url, /^data:video\/mp4;base64,/);
        return Response.json({ choices: [{ message: { content: "video observation" } }] });
      }) as typeof fetch;
      assert.equal(await analyzeMediaWithProvider(file.filename, "Inspect this", "low"), "video observation");
    });
  } finally { globalThis.fetch = originalFetch; await fs.rm(file.directory, { recursive: true, force: true }); }
});

test("custom provider rejects incomplete configuration before network access", async () => {
  const file = await temporaryFile("sample.wav", Buffer.from("fixture audio"));
  const originalFetch = globalThis.fetch;
  let calls = 0;
  try {
    globalThis.fetch = (async () => { calls++; throw new Error("must not fetch"); }) as typeof fetch;
    await withEnv({ CODEX_VIDEO_PROVIDER: "custom", CUSTOM_BASE_URL: undefined, CUSTOM_VIDEO_MODEL: "reader", CUSTOM_ASR_MODEL: "asr" }, async () => {
      await assert.rejects(() => analyzeTextWithProvider("missing base"), /CUSTOM_BASE_URL/);
    });
    await withEnv({ CODEX_VIDEO_PROVIDER: "custom", CUSTOM_BASE_URL: "https://provider.fixture/v1", CUSTOM_VIDEO_MODEL: undefined, CUSTOM_ASR_MODEL: "asr" }, async () => {
      await assert.rejects(() => analyzeTextWithProvider("missing reader"), /CUSTOM_VIDEO_MODEL/);
    });
    await withEnv({ CODEX_VIDEO_PROVIDER: "custom", CUSTOM_BASE_URL: "https://provider.fixture/v1", CUSTOM_VIDEO_MODEL: "reader", CUSTOM_ASR_MODEL: undefined }, async () => {
      await assert.rejects(() => transcribeAudioWithProvider(file.filename), /CUSTOM_ASR_MODEL/);
    });
    assert.equal(calls, 0);
  } finally { globalThis.fetch = originalFetch; await fs.rm(file.directory, { recursive: true, force: true }); }
});

test("provider settings are frozen for an invocation across hot reload", async () => {
  await withEnv({ CODEX_VIDEO_PROVIDER: "stepfun", STEPFUN_VIDEO_MODEL: "model-a" }, async () => {
    const observed = await runWithProviderSnapshot(async () => {
      process.env.STEPFUN_VIDEO_MODEL = "model-b";
      await Promise.resolve();
      return configuredVideoModel();
    });
    assert.equal(observed, "model-a");
  });
});

test("redaction includes secrets from the active snapshot and the live environment", async () => {
  await withEnv({ CUSTOM_API_KEY: "old-snapshot-secret", BILIBILI_COOKIES_FILE: "C:/fixture/cookies.txt" }, async () => {
    const result = runWithProviderSnapshot(() => {
      process.env.CUSTOM_API_KEY = "new-live-secret";
      return {
        text: redactSensitiveText("old-snapshot-secret new-live-secret"),
        diagnostic: safeDiagnostic("old-snapshot-secret new-live-secret"),
        diagnosticUrl: safeDiagnostic("https://user:pass@example.com/old-snapshot-secret/file.mp4"),
        snapshot: sanitizeResearchSnapshot({ error: "old-snapshot-secret new-live-secret" }),
        cookiePath: redactSensitiveText("C:/fixture/cookies.txt"),
        patterns: redactSensitiveText("sk-proj-abcdef ghp_abcdef github_pat_abcdef"),
        authorization: redactSensitiveText("Authorization: Bearer sk-proj-abcdef"),
        xAuthorization: redactSensitiveText("x-authorization: Bearer token-abc123"),
        urlPath: redactSensitiveText("https://cdn.example.com/old-snapshot-secret/file.mp4"),
        urlSnapshot: sanitizeResearchSnapshot({ canonicalUrl: "https://example.test/sk-proj-abcdef" }),
        paths: sanitizeResearchSnapshot({ filepath: "/tmp/data", codepath: "/src", file_path: "/private/file", audioPath: "/private/audio", tokenCount: 12, myHeaders: ["value"], accessToken: "private-token", refreshToken: "private-refresh", clientSecret: "private-secret", authorizationHeader: "Bearer private-header", myApiKey: "private-api-key", userAccessToken: "private-access-token", dbPassword: "private-password", serviceSecretKey: "private-secret-key", webhookSecret: "private-webhook", mediaUrl: "https://cdn.example.com/private.mp4", apiKeys: ["plural-secret"], accessTokens: ["access-secrets"], "refresh-token": "hyphen-secret", accessKeyValue: "private-access-key", accessKeyValues: ["private-access-keys"], sessionKeyValue: "private-session-key", sessionKeyValues: ["private-session-keys"], "file-path": "/private/file", "audio-path": "/private/audio", mediaUrls: ["https://cdn.example.com/private.mp4"], downloadUrls: ["https://cdn.example.com/download.mp4"], filePaths: ["/private/file"], audioPaths: ["/private/audio"], "media-urls": ["https://cdn.example.com/private.mp4"], "file-paths": ["/private/file"] }),
      };
    });
    assert.equal(result.text, "[redacted] [redacted]");
    assert.equal(result.diagnostic, "[credential omitted] [credential omitted]");
    assert.doesNotMatch(result.diagnosticUrl, /user:pass|old-snapshot-secret/);
    assert.match(result.diagnosticUrl, /example\.com/);
    assert.equal(result.snapshot.error, "[redacted] [redacted]");
    assert.equal(result.cookiePath, "C:/fixture/cookies.txt");
    assert.equal(result.patterns, "[redacted] [redacted] [redacted]");
    assert.equal(result.authorization, "[redacted]");
    assert.equal(result.xAuthorization, "[redacted]");
    assert.doesNotMatch(result.urlPath, /old-snapshot-secret/);
    assert.match(result.urlPath, /redacted/);
    assert.doesNotMatch(result.urlSnapshot.canonicalUrl, /sk-proj-abcdef/);
    assert.match(result.urlSnapshot.canonicalUrl, /redacted/);
    assert.equal(result.paths.filepath, "[redacted]");
    assert.equal(result.paths.codepath, "/src");
    assert.equal(result.paths.file_path, "[redacted]");
    assert.equal(result.paths.audioPath, "[redacted]");
    assert.equal(result.paths.tokenCount, 12);
    assert.equal(result.paths.myHeaders, "[redacted]");
    assert.equal(result.paths.accessToken, "[redacted]");
    assert.equal(result.paths.refreshToken, "[redacted]");
    assert.equal(result.paths.clientSecret, "[redacted]");
    assert.equal(result.paths.authorizationHeader, "[redacted]");
    assert.equal(result.paths.myApiKey, "[redacted]");
    assert.equal(result.paths.userAccessToken, "[redacted]");
    assert.equal(result.paths.dbPassword, "[redacted]");
    assert.equal(result.paths.serviceSecretKey, "[redacted]");
    assert.equal(result.paths.webhookSecret, "[redacted]");
    assert.equal(result.paths.mediaUrl, "[redacted]");
    assert.equal(result.paths.apiKeys, "[redacted]");
    assert.equal(result.paths.accessTokens, "[redacted]");
    assert.equal(result.paths["refresh-token"], "[redacted]");
    assert.equal(result.paths.accessKeyValue, "[redacted]");
    assert.equal(result.paths.accessKeyValues, "[redacted]");
    assert.equal(result.paths.sessionKeyValue, "[redacted]");
    assert.equal(result.paths.sessionKeyValues, "[redacted]");
    assert.equal(result.paths["file-path"], "[redacted]");
    assert.equal(result.paths["audio-path"], "[redacted]");
    assert.equal(result.paths.mediaUrls, "[redacted]");
    assert.equal(result.paths.downloadUrls, "[redacted]");
    assert.equal(result.paths.filePaths, "[redacted]");
    assert.equal(result.paths.audioPaths, "[redacted]");
    assert.equal(result.paths["media-urls"], "[redacted]");
    assert.equal(result.paths["file-paths"], "[redacted]");
  });
});
