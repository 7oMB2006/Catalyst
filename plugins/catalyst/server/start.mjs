import { spawn } from "node:child_process";
import { ConfigurationReader, clearInheritedCredentials } from "./configuration.mjs";
import { checkExecutable, prepareLaunch, SetupError } from "./runtime.mjs";

clearInheritedCredentials();

try {
  const arguments_ = process.argv.slice(2);
  if (arguments_.some((value) => value !== "--check") || arguments_.length > 1) {
    throw new SetupError("Usage: node server/start.mjs [--check]");
  }
  const configuration = await new ConfigurationReader(new URL("../", import.meta.url)).current();
  const launch = await prepareLaunch(configuration, process.env);
  await checkExecutable(launch.environment.YTDLP_PATH, "yt-dlp");
  await checkExecutable(launch.environment.YTDLP_PYTHON, "yt-dlp Python");
  await checkExecutable(launch.environment.FFMPEG_PATH, "FFmpeg");

  if (arguments_[0] === "--check") {
    process.stdout.write(`${JSON.stringify({
      status: "ok",
      provider: launch.provider,
      runtimeDirectory: launch.runtimeDirectory,
      node: process.versions.node,
      message: "Catalyst runtime and saved plugin settings are ready. No provider request was made.",
    })}\n`);
  } else {
    const child = spawn(process.execPath, [launch.entry], {
      cwd: launch.runtimeDirectory,
      env: launch.environment,
      stdio: "inherit",
      windowsHide: true,
    });
    const terminate = () => child.kill();
    for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, terminate);
    const code = await new Promise((done, fail) => {
      child.once("error", () => fail(new SetupError("The Catalyst runtime could not start.")));
      child.once("exit", (status) => done(status ?? 1));
    }).finally(() => {
      for (const signal of ["SIGINT", "SIGTERM"]) process.off(signal, terminate);
    });
    process.exitCode = code;
  }
} catch (error) {
  process.stderr.write(`Catalyst DFSC: ${error instanceof SetupError ? error.message
    : "Startup failed. Review the saved plugin settings and Catalyst runtime, then restart the session."}\n`);
  process.exitCode = 1;
}
