import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { dfscModelRevision, installDfscModelRouting } from "../src/dfsc-model-routing.js";
import {
  analyzeImagesWithProvider, analyzeMediaWithProvider, analyzeTextWithProvider, transcribeAudioWithProvider,
} from "../src/video-analysis.js";

test("all Catalyst model calls use the selected Broker route; denial and unassigned capabilities never fall back", async () => {
  const dir = await mkdtemp(join(tmpdir(), "catalyst-broker-routing-"));
  const video = join(dir, "fixture.mp4"), image = join(dir, "fixture.png"), audio = join(dir, "fixture.wav");
  const revision = "a".repeat(64);
  const leaseRevision = "b".repeat(64);
  let contextRevision = leaseRevision;
  const ids = ["model.text", "model.video", "model.image", "model.asr"];
  const calls: { capability: string; input: object }[] = [];
  let unavailable: string | undefined, deny: string | undefined;
  try {
    await writeFile(video, "fixture video bytes");
    await writeFile(image, Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    await writeFile(audio, "fixture audio bytes");
    installDfscModelRouting({ revision, host: {
      mode: "follow", independentCapabilities: [],
      async context() { return { revision: contextRevision, capabilities: ids.map(id => ({ id, available: id !== unavailable })) }; },
      async invoke(request) {
        assert.equal(request.revision, leaseRevision);
        calls.push(request);
        if (request.capability === deny) throw Object.assign(new Error("Denied by DFSC"), { code: "DENIED" });
        return { text: request.capability };
      },
    } });
    assert.equal(dfscModelRevision(), revision);
    assert.equal(await analyzeTextWithProvider("hello"), "model.text");
    assert.equal(dfscModelRevision(), revision);
    assert.equal(await analyzeMediaWithProvider(video, "read", "low"), "model.video");
    assert.equal(await analyzeImagesWithProvider([image], "read"), "model.image");
    assert.equal(await transcribeAudioWithProvider(audio), "model.asr");
    assert.deepEqual(calls.map(call => call.capability), ids);
    assert.ok("video" in calls[1].input && "image" in calls[2].input && "audio" in calls[3].input);
    assert.match(JSON.stringify(calls[1].input), /coarse pass/u);
    unavailable = "model.text";
    await assert.rejects(analyzeMediaWithProvider(audio, "read"), { code: "CAPABILITY_UNAVAILABLE" });
    assert.equal(calls.length, 4);
    await assert.rejects(analyzeTextWithProvider("hello"), { code: "CAPABILITY_UNAVAILABLE" });
    assert.equal(calls.length, 4);
    contextRevision = "c".repeat(64);
    await assert.rejects(analyzeTextWithProvider("hello"), { code: "STALE_CONTEXT" });
    assert.equal(calls.length, 4);
    contextRevision = leaseRevision;
    deny = "model.video";
    await assert.rejects(analyzeMediaWithProvider(video, "read"), { code: "DENIED" });
    assert.equal(calls.length, 5);
  } finally { await rm(dir, { recursive: true, force: true }); }
});
