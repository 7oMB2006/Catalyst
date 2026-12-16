import { isAbsolute, join } from "node:path";
import { pathToFileURL } from "node:url";
import { ConfigurationReader } from "../server/configuration.mjs";
import { configurationEnvironment, prepareRuntime } from "../server/runtime.mjs";

const [mode, portFlag, portValue, profileFlag, profile, ...rest] = process.argv.slice(2);
const port = Number(portValue);
if (!process.send || mode !== "--dfsc-managed" || portFlag !== "--port" || profileFlag !== "--profile"
  || !profile || !isAbsolute(profile) || rest.length || !Number.isInteger(port) || port < 1 || port > 65535) process.exit(1);

let close;
process.once("disconnect", () => {
  if (!close) process.exit(0);
  else void close().finally(() => process.exit(0));
});

process.once("message", async init => {
  if (init?.type !== "dfsc-webui-init"
    || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u.test(init.instance)
    || !/^[a-f0-9]{64}$/u.test(init.fingerprint)) process.exit(1);
  try {
    const configurationReader = new ConfigurationReader(new URL("../", import.meta.url));
    const identity = await configurationReader.installation();
    if (identity.instance !== init.instance || identity.fingerprint !== init.fingerprint
      || identity.webui?.auth !== "local-ticket-v1" || identity.webui?.managedEntry !== "dist/catalyst-webui.mjs") process.exit(1);
    const readSettings = async () => {
      try { return await new ConfigurationReader(new URL("../", import.meta.url)).current(init, { optional: true }); }
      catch { return { values: {}, secrets: {}, revision: "unconfigured" }; }
    };
    const installed = await readSettings();
    const { runtimeDirectory, entry } = await prepareRuntime(installed.values);
    const { startDfscSetup, dfscReaderConfiguration } = await import(pathToFileURL(join(runtimeDirectory, "dist", "setup", "dfsc.js")).href);
    const environment = async () => {
      const current = await readSettings();
      if (current.values.runtime_directory !== installed.values.runtime_directory) throw new Error("Restart Catalyst WebUI.");
      const environment = configurationEnvironment(current, process.env, { models: false });
      const provider = current.values.provider || "stepfun";
      const key = `${provider.toUpperCase()}_API_KEY`;
      if (current.secrets[key.toLowerCase()]) environment[key] = "configured";
      if (provider === "custom") {
        environment.CUSTOM_BASE_URL = current.values.custom_base_url || "";
        environment.CUSTOM_VIDEO_MODEL = current.values.custom_video_model || "";
        environment.CUSTOM_ASR_MODEL = current.values.custom_asr_model || "";
      }
      return environment;
    };
    const configuration = ["independent-settings-v1", "catalyst-settings-v1"].includes(init.settings)
      ? undefined : dfscReaderConfiguration(readSettings, environment);
    const { close: cleanup } = await startDfscSetup({
      port, profile, instance: init.instance, key: init.key, entry, environment, configuration,
    });
    close = cleanup;
    if (!process.connected) { await close(); process.exit(0); }
    process.send({ type: "dfsc-webui-ready", port });
  } catch (error) {
    if (error.code === "EADDRINUSE") process.send({ type: "dfsc-webui-port-in-use" }, () => process.exit(1));
    else process.exit(1);
  }
});
