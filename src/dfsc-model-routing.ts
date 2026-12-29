import { open } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import type { ExecutionContext } from "./contracts.js";

export type ModelCapability = "model.text" | "model.image" | "model.video" | "model.asr";
type Attachment = { mimeType: string; data: string };
type Input = { messages: { role: "user"; content: string }[]; image?: Attachment; video?: Attachment } | { audio: Attachment };
interface Host {
  mode: "follow" | "independent";
  independentCapabilities?: readonly string[];
  context(options?: { signal?: AbortSignal }): Promise<{
    revision: string; capabilities: { id: string; available: boolean; reason?: string }[];
  }>;
  invoke(request: { requestId: string; revision: string; capability: ModelCapability; input: Input },
    options?: { signal?: AbortSignal }): Promise<{ text: string }>;
}
type Routing = { host: Host; revision: string; leaseRevision?: string };
let routing: Routing | undefined;

export function installDfscModelRouting(next: Routing): void {
  if (routing || !/^[a-f0-9]{64}$/u.test(next.revision)) throw new Error("Invalid DFSC model selection.");
  routing = next;
}

export function dfscModelRevision(): string | undefined { return routing?.revision; }

export function directModel(capability: ModelCapability): boolean {
  if (!routing) return true;
  const { host } = routing;
  return host.independentCapabilities?.includes(capability) ?? host.mode === "independent";
}

const unavailable = () => Object.assign(new Error("This model capability is unavailable. Check its source and authorization in DFSC."), {
  code: "CAPABILITY_UNAVAILABLE",
});
const stale = () => Object.assign(new Error("The DFSC model selection changed. Restart the current session."), {
  code: "STALE_CONTEXT",
});

async function currentContext(host: Host, context?: ExecutionContext) {
  const current = await host.context({ signal: context?.signal });
  // Selection revisions key persistent results; the Broker independently rotates each launch lease.
  if (!routing || routing.host !== host || !/^[a-f0-9]{64}$/u.test(current.revision)) throw stale();
  routing.leaseRevision ??= current.revision;
  if (current.revision !== routing.leaseRevision) throw stale();
  return current;
}

export async function assertDfscCapabilities(capabilities: readonly ModelCapability[], context?: ExecutionContext): Promise<void> {
  const active = routing;
  if (!active || active.host.mode !== "follow") return;
  const required = capabilities.filter(capability => !directModel(capability));
  if (!required.length) return;
  const current = await currentContext(active.host, context);
  for (const capability of required) {
    if (!current.capabilities.find(item => item.id === capability)?.available) throw unavailable();
  }
}

export async function invokeDfscModel(capability: ModelCapability, input: Input, context?: ExecutionContext): Promise<string> {
  const host = routing?.host;
  if (!host || directModel(capability) || host.mode !== "follow") throw unavailable();
  const options = { signal: context?.signal };
  const current = await currentContext(host, context);
  const capabilityState = current.capabilities.find(item => item.id === capability);
  if (!capabilityState?.available) throw unavailable();
  const result = await host.invoke({ requestId: randomUUID(), revision: current.revision, capability, input }, options);
  if (typeof result.text !== "string" || !result.text.trim()) throw new Error("DFSC returned no model output.");
  return result.text;
}

export const modelMessage = (content: string) => [{ role: "user" as const, content }];

export async function readDfscMedia(filename: string, mimeType: string, limit: number, context?: ExecutionContext): Promise<Attachment> {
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
  } finally { await handle.close(); }
}
