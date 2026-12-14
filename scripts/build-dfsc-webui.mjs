import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const source = join(root, "plugins", "catalyst", "server", "webui.mjs");
const target = join(root, "plugins", "catalyst", "dist", "catalyst-webui.mjs");
const content = await readFile(source);
await mkdir(dirname(target), { recursive: true });
await writeFile(target, content);
