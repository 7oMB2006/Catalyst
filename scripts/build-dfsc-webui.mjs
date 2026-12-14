import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const source = join(root, "plugins", "catalyst", "server", "webui.mjs");
const target = join(root, "plugins", "catalyst", "dist", "catalyst-webui.mjs");
const content = await readFile(source);
await mkdir(dirname(target), { recursive: true });
await writeFile(target, content);
const webSource = join(root, "web", "setup");
const webTarget = join(root, "plugins", "catalyst", "runtime", "web", "setup");
await rm(webTarget, { recursive: true, force: true });
await cp(webSource, webTarget, { recursive: true });
