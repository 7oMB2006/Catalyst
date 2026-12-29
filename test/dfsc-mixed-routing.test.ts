import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { installDfscModelRouting } from "../src/dfsc-model-routing.js";
import { analyzeTextWithProvider, transcribeAudioWithProvider } from "../src/video-analysis.js";

test("mixed routes keep an independently configured text model separate from Broker ASR", async t => {
  const directory = await mkdtemp(join(tmpdir(), "catalyst-mixed-routes-"));
  const wav = join(directory, "fixture.wav");
  const environment = {
    CODEX_VIDEO_PROVIDER: "custom", CUSTOM_BASE_URL: "http://127.0.0.1:1234/v1",
    CUSTOM_VIDEO_MODEL: "independent-model", CUSTOM_API_KEY: "independent-fixture-key",
  };
  const old = Object.fromEntries(Object.keys(environment).map(key => [key, process.env[key]]));
  Object.assign(process.env, environment);
  let direct = 0, broker = 0;
  let lease = "c".repeat(64);
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    direct++;
    assert.equal(url, `${environment.CUSTOM_BASE_URL}/chat/completions`);
    assert.equal(new Headers(init.headers).get("authorization"), `Bearer ${environment.CUSTOM_API_KEY}`);
    assert.equal(JSON.parse(String(init.body)).model, environment.CUSTOM_VIDEO_MODEL);
    return Response.json({ choices: [{ message: { content: "independent" } }] });
  });
  try {
    await writeFile(wav, "fixture");
    installDfscModelRouting({ revision: "b".repeat(64), host: {
      mode: "follow", independentCapabilities: ["model.text"],
      async context() { return { revision: lease, capabilities: [{ id: "model.asr", available: true }] }; },
      async invoke(payload) {
        broker++;
        assert.equal(payload.revision, lease);
        assert.equal(payload.capability, "model.asr");
        assert.ok(!JSON.stringify(payload).includes(environment.CUSTOM_API_KEY));
        return { text: "broker" };
      },
    } });
    assert.equal(await analyzeTextWithProvider("hello"), "independent");
    assert.equal(await transcribeAudioWithProvider(wav), "broker");
    lease = "d".repeat(64);
    await assert.rejects(transcribeAudioWithProvider(wav), { code: "STALE_CONTEXT" });
    assert.deepEqual([direct, broker], [1, 1]);
  } finally {
    for (const [key, value] of Object.entries(old)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await rm(directory, { recursive: true, force: true });
  }
});
