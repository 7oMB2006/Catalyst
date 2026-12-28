import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { runInNewContext } from "node:vm";

test("only a new China Plan routing draft can suggest shared standard ASR 3", async () => {
  const source = await readFile(new URL("../web/setup/app.js", import.meta.url), "utf8");
  assert.equal(await readFile(new URL("../plugins/catalyst/runtime/web/setup/app.js", import.meta.url), "utf8"), source);
  const start = source.indexOf("function renderRouting(");
  const end = source.indexOf("routingForm.addEventListener", start);
  assert.ok(start >= 0 && end > start);
  let selection;
  const render = runInNewContext(`(${source.slice(start, end).trim()})`, {
    routingForm: {}, routingFields: { replaceChildren() {} }, Option: class {},
    document: { querySelector: () => ({}), createElement: () => ({ add() {}, append(select) { selection = select.value; } }) },
  });
  const id = "model.asr";
  const route = { mode: "unconfigured", account: { channel: "plan", region: "cn" }, models: {},
    independentCapabilities: [], capabilities: [{ id, independent: true, models: ["stepaudio-3-asr", "stepaudio-2.5-asr"] }] };
  const check = (overrides, expected) => {
    selection = undefined;
    render({ ...route, ...overrides });
    assert.equal(selection, expected);
  };
  check({}, "dfsc:stepaudio-3-asr");
  check({ account: undefined }, "");
  check({ account: { channel: "api", region: "cn" } }, "");
  check({ account: { channel: "plan", region: "oversea" } }, "");
  check({ capabilities: [{ id, models: ["stepaudio-2.5-asr"] }] }, "");
  check({ mode: "paused" }, "");
  check({ mode: "routed", models: { "model.video": "step-3.7-flash" } }, "");
  check({ mode: "follow", models: { [id]: "stepaudio-2.5-asr" } }, "dfsc:stepaudio-2.5-asr");
  check({ mode: "routed", independentCapabilities: [id] }, "independent");
});
