#!/usr/bin/env node
import { startConfigReloadWatcher } from "./config-reload.js";
import "dotenv/config";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createCatalystServer } from "./mcp-server.js";
import { registerLegacyWorkflowTools } from "./legacy-workflow-tools.js";

// Explicit compatibility entry point for saved task workflows and the task CLI.
startConfigReloadWatcher();
const server = createCatalystServer();
registerLegacyWorkflowTools(server);
await server.connect(new StdioServerTransport());
