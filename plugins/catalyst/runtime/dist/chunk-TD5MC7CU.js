import { createRequire as __dfscCreateRequire } from "node:module"; const require = __dfscCreateRequire(import.meta.url);

// src/dfsc-model-routing.ts
import { open } from "node:fs/promises";
import { randomUUID } from "node:crypto";
var routing;
function installDfscModelRouting(next) {
  if (routing || !/^[a-f0-9]{64}$/u.test(next.revision)) throw new Error("Invalid DFSC model selection.");
  routing = next;
}
function dfscModelRevision() {
  return routing?.revision;
}
function directModel(capability) {
  if (!routing) return true;
  const { host } = routing;
  return host.independentCapabilities?.includes(capability) ?? host.mode === "independent";
}
var unavailable = () => Object.assign(new Error("This model capability is unavailable. Check its source and authorization in DFSC."), {
  code: "CAPABILITY_UNAVAILABLE"
});
var stale = () => Object.assign(new Error("The DFSC model selection changed. Restart the current session."), {
  code: "STALE_CONTEXT"
});
async function currentContext(host, context) {
  const current = await host.context({ signal: context?.signal });
  if (!routing || routing.host !== host || !/^[a-f0-9]{64}$/u.test(current.revision)) throw stale();
  routing.leaseRevision ??= current.revision;
  if (current.revision !== routing.leaseRevision) throw stale();
  return current;
}
async function assertDfscCapabilities(capabilities, context) {
  const active = routing;
  if (!active || active.host.mode !== "follow") return;
  const required = capabilities.filter((capability) => !directModel(capability));
  if (!required.length) return;
  const current = await currentContext(active.host, context);
  for (const capability of required) {
    if (!current.capabilities.find((item) => item.id === capability)?.available) throw unavailable();
  }
}
async function invokeDfscModel(capability, input, context) {
  const host = routing?.host;
  if (!host || directModel(capability) || host.mode !== "follow") throw unavailable();
  const options = { signal: context?.signal };
  const current = await currentContext(host, context);
  const capabilityState = current.capabilities.find((item) => item.id === capability);
  if (!capabilityState?.available) throw unavailable();
  const result = await host.invoke({ requestId: randomUUID(), revision: current.revision, capability, input }, options);
  if (typeof result.text !== "string" || !result.text.trim()) throw new Error("DFSC returned no model output.");
  return result.text;
}
var modelMessage = (content) => [{ role: "user", content }];
async function readDfscMedia(filename, mimeType, limit, context) {
  const handle = await open(filename, "r");
  try {
    const info = await handle.stat();
    const fail = () => Object.assign(new Error("The media exceeds the DFSC model request budget or changed while reading. Select a smaller clip."), { code: "RESOURCE_LIMIT" });
    if (!info.isFile() || info.size <= 0 || info.size > limit) throw fail();
    const buffer = Buffer.alloc(info.size + 1);
    let size = 0;
    while (size < buffer.length) {
      context?.signal.throwIfAborted();
      const { bytesRead } = await handle.read(buffer, size, buffer.length - size);
      if (!bytesRead) break;
      size += bytesRead;
    }
    if (size !== info.size) throw fail();
    return { mimeType, data: buffer.subarray(0, size).toString("base64") };
  } finally {
    await handle.close();
  }
}

export {
  installDfscModelRouting,
  dfscModelRevision,
  directModel,
  assertDfscCapabilities,
  invokeDfscModel,
  modelMessage,
  readDfscMedia
};
