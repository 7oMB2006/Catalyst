# Catalyst WebUI for DFSC

The staged package contains the Catalyst MCP, original WebUI, and locked
JavaScript dependencies. Starting the WebUI does not require a source
checkout, saved credentials, or a model provider. An optional local runtime
override is available in the DFSC configuration.

This preview requires a DFSC 1.0.x build with managed `webui`,
`local-ticket-v1`, and `independent-settings-v1`. The offline `frontends` API
does not launch the service or provide access to its settings. Older 1.0.x
builds may still expose the MCP tools without the WebUI button.

Start the service from the plugin's WebUI tab, using 8878 or a free custom
port, then choose Open WebUI. The original Catalyst settings page opens in
the right sidebar by default. The system browser is also supported. Stop or
restart it from the same tab; reopening a page does not start the service.

The WebUI edits the independent provider and platform settings in the same
profile as the DFSC form. Only DFSC assigns model capabilities, chooses the
official account and models, and asks for Broker authorization. No route
automatically falls back to a different source. Refresh the page to load newer
settings and restart the current session in DFSC to apply saved changes. API keys are
write-only. Runtime and executable paths remain in the DFSC form. Platform
sign-in uses a separate local browser window and keeps its Cookie files under
the managed profile; no other DFSC account or plugin is accessible. The free
local checks do not send model requests; future MCP calls may consume provider
credits.

`npm run setup` remains the standalone setup page. It uses its own `.env` and
still offers Codex and Claude Code registration. It does not read or update
DFSC's settings.

## Verification boundary

On December 7, 2026, the Windows DFSC Plugin Frontends Preview build based
on `9c0edc21` passed native installation of the local bundled r4 package,
keyless startup, sidebar loading, rejection of unauthenticated settings
requests, mixed Broker and independent configuration, session restart,
stale-draft rejection, port replacement, and stop. The earlier DFSC Plugin
WebUI Preview opened the same page but rejected the synthetic Broker
selection with `invalid-configuration`. These results apply only to those
test builds and fixtures, not to the public marketplace upgrade path,
live provider calls, or platform sign-in.
