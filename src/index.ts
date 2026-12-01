#!/usr/bin/env node
import { startConfigReloadWatcher } from "./config-reload.js";
import "dotenv/config";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createCatalystServer } from "./mcp-server.js";

startConfigReloadWatcher();
await createCatalystServer().connect(new StdioServerTransport());
