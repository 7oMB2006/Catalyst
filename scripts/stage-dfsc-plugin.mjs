import assert from "node:assert/strict";
import { cp, mkdir, readFile, readdir, realpath, rm, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";

const [target, hostClient, mode] = process.argv.slice(2);
assert.ok(isAbsolute(target ?? "") && isAbsolute(hostClient ?? "") && [undefined, "--market"].includes(mode),
  "Usage: npm run stage:dfsc -- <absolute new output directory> <absolute DFSC host-client directory> [--market]");
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const source = join(root, "plugins", "catalyst");
const relativeTarget = relative(source, resolve(target));
const insideSource = relativeTarget === "" || (!relativeTarget.startsWith(`..${sep}`) && relativeTarget !== ".." && !isAbsolute(relativeTarget));
assert.ok(!insideSource, "Stage outside the source plugin.");
await realpath(hostClient);
const protocol = await import(pathToFileURL(join(hostClient, "protocol.mjs")).href);
const hostDeclaration = JSON.parse(await readFile(join(source, "dfsc.host.json"), "utf8"));
const pluginManifest = JSON.parse(await readFile(join(source, "step.plugin.json"), "utf8"));
protocol.parseHostDeclaration(hostDeclaration, pluginManifest);
const output = mode ? join(target, "plugins", "catalyst") : target;
await mkdir(target);
if (mode) await mkdir(dirname(output), { recursive: true });
await cp(source, output, { recursive: true });
const client = join(output, "server", "host-client");
await mkdir(client, { recursive: true });
for (const file of ["client.mjs", "protocol.mjs", "LICENSE"])
  await cp(join(hostClient, file), join(client, file));

const runtime = join(output, "runtime");
await rm(runtime, { recursive: true, force: true });
await mkdir(join(runtime, "web"), { recursive: true });
const { name, version } = JSON.parse(await readFile(join(root, "package.json"), "utf8"));
await writeFile(join(runtime, "package.json"), JSON.stringify({ name, version, type: "module", private: true }));
await cp(join(root, "LICENSE"), join(runtime, "LICENSE"));
await cp(join(root, "web", "setup"), join(runtime, "web", "setup"), { recursive: true });
const playwright = join(root, "node_modules", "playwright-core");
const lock = JSON.parse(await readFile(join(root, "package-lock.json"), "utf8"));
assert.equal(JSON.parse(await readFile(join(playwright, "package.json"), "utf8")).version,
  lock.packages["node_modules/playwright-core"].version, "Playwright Core must match the lockfile.");
await mkdir(join(runtime, "node_modules"));
await cp(playwright, join(runtime, "node_modules", "playwright-core"), { recursive: true });
const result = await build({
  absWorkingDir: root, entryPoints: { index: "src/index.ts", "setup/dfsc": "src/setup/dfsc.ts",
    "dfsc-model-routing": "src/dfsc-model-routing.ts" },
  outdir: join(runtime, "dist"),
  bundle: true, splitting: true, format: "esm", platform: "node", target: "node24", metafile: true,
  external: ["playwright-core", "ffmpeg-static", "yt-dlp-exec"],
  banner: { js: 'import { createRequire as __dfscCreateRequire } from "node:module"; const require = __dfscCreateRequire(import.meta.url);' },
  legalComments: "linked",
});
const dependencyRoots = new Set(Object.keys(result.metafile.inputs).flatMap(file => {
  const match = /^(.*node_modules\/(?:@[^/]+\/)?[^/]+)\//u.exec(file);
  return match ? [match[1]] : [];
}));
const notices = [];
for (const packagePath of [...dependencyRoots].sort()) {
  const directory = join(root, packagePath);
  const metadata = JSON.parse(await readFile(join(directory, "package.json"), "utf8"));
  const files = (await readdir(directory)).filter(file => /^(?:licen[sc]e|notice|copying)(?:[.-].*)?$/iu.test(file));
  notices.push(`# ${metadata.name}@${metadata.version} (${metadata.license ?? "see project license"})\n\n`
    + (await Promise.all(files.map(file => readFile(join(directory, file), "utf8")))).join("\n\n"));
}
await writeFile(join(runtime, "THIRD_PARTY_NOTICES.txt"), notices.join("\n\n"));
if (mode) {
  await mkdir(join(target, ".step-plugin"));
  await writeFile(join(target, ".step-plugin", "marketplace.json"), JSON.stringify({
    name: "catalyst-bundled-preview", plugins: [{ name: "catalyst", source: "./plugins/catalyst" }],
  }, null, 2) + "\n");
}
console.log(`Staged Catalyst DFSC plugin: ${output}`);
