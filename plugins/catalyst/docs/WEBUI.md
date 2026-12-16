# Catalyst WebUI for DFSC

The staged package contains the Catalyst MCP, original WebUI, and locked
JavaScript dependencies. Starting the WebUI does not require a source
checkout, saved credentials, or a model provider. An optional local runtime
override is available in the DFSC configuration.

This candidate needs managed `webui`, `local-ticket-v1`, and the frontend
host SDK. The offline `frontends` API cannot launch the service or provide
its host bridge. Editing and Broker route selection require
`catalyst-settings-v1` from DFSC PR #320. Older hosts with the managed
frontend protocol but without that settings contract may open the read-only
view; older builds without managed WebUI may expose MCP tools only. These
are capability boundaries, not a blanket compatibility claim.

Start the service from the plugin's WebUI tab, using 8878 or a free custom
port, then choose Open WebUI. The original Catalyst settings page opens in
the right sidebar by default. The system browser is also supported. Stop or
restart it from the same tab; reopening a page does not start the service.

The managed page reads the authenticated account model catalog through the
frontend host SDK and can return a bounded setup summary to the bound Agent.
Startup identity is validated against the active installation receipt; a stale
or revoked settings binding no longer prevents the service from opening. On
a host supporting `catalyst-settings-v1`, the page edits independent provider,
tool paths and supported Cookie file paths in DFSC's existing settings store.
Choose a supported DFSC model, an explicit independent provider, or no model
for each capability. The host validates the selected account and route and
asks for Broker authorization when needed; a listed adapter is not an
entitlement. Older hosts without the managed settings protocol still open
the previous read-only view. A stale model source can be reselected in the
page. No route falls back to another source. Refresh to load newer settings
and restart the current session to apply a save. API keys are write-only,
and the settings page never returns Cookie contents.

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

The current `local-ticket-v1` plus frontend-host-SDK page was also exercised
with a synthetic host bridge: account models were rendered, the independent
settings form was read-only, and desktop/390px layouts had no overflow.
