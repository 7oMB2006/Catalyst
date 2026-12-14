import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { ConfigurationReader, clearInheritedCredentials } from "./configuration.mjs";
import { checkDownloader, checkExecutable, prepareLaunch, SetupError } from "./runtime.mjs";

clearInheritedCredentials();

try {
  const arguments_ = process.argv.slice(2);
  if (arguments_.some((value) => value !== "--check") || arguments_.length > 1) {
    throw new SetupError("Usage: node server/start.mjs [--check]");
  }
  const check = arguments_[0] === "--check";
  let routing;
  if (!check) {
    const raw = process.env.DFSC_LAUNCH_CONTEXT;
    const launchContext = JSON.parse(raw);
    const { createHostClient } = await import("./host-client/client.mjs");
    const client = createHostClient({ pluginId: "catalyst", consumer: "research" });
    const independentCapabilities = launchContext.independentCapabilities
      ?? (launchContext.mode === "independent" ? launchContext.capabilities : []);
    routing = { host: { ...client, independentCapabilities }, revision: launchContext.revision, independentCapabilities };
  }
  const independent = routing?.host.configurationRevision ?? null;
  const usesDirectModels = check || Boolean(routing?.independentCapabilities?.length);
  // Platform and tool settings still apply when all models use Broker.
  const configuration = await new ConfigurationReader(new URL("../", import.meta.url))
    .current(undefined, { optional: !check && !independent });
  if (independent && configuration.revision !== independent)
    throw new SetupError("Catalyst configuration changed. Save the model sources and restart the current DFSC session.");
  const launch = await prepareLaunch(configuration, process.env, {
    models: usesDirectModels,
    capabilities: check ? ["model.text", "model.image", "model.video", "model.asr"] : routing?.independentCapabilities ?? [],
  });
  await checkDownloader(launch.environment);
  await checkExecutable(launch.environment.FFMPEG_PATH, "FFmpeg");

  if (check) {
    process.stdout.write(`${JSON.stringify({
      status: "ok",
      provider: launch.provider,
      runtimeDirectory: launch.runtimeDirectory,
      node: process.versions.node,
      message: "Catalyst runtime and saved plugin settings are ready. No provider request was made.",
    })}\n`);
  } else {
    for (const key of Object.keys(process.env))
      if (!Object.hasOwn(launch.environment, key)) delete process.env[key];
    Object.assign(process.env, launch.environment);
    process.env.CATALYST_SESSION_DIR = join(routing.host.dataDirectory, "sessions");
    process.env.CATALYST_TASK_DIR = join(routing.host.dataDirectory, "tasks");
    const { installDfscModelRouting } = await import(pathToFileURL(join(launch.runtimeDirectory, "dist", "dfsc-model-routing.js")).href);
    installDfscModelRouting(routing);
    await import(pathToFileURL(launch.entry).href);
  }
} catch (error) {
  process.stderr.write(`Catalyst DFSC: ${error instanceof SetupError ? error.message
    : "Startup failed. Review the saved plugin settings and Catalyst runtime, then restart the session."}\n`);
  process.exitCode = 1;
}
