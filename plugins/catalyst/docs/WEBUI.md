# Catalyst WebUI for DFSC

The staged package contains the Catalyst MCP, original WebUI, and locked
JavaScript dependencies. Starting the WebUI does not require a source
checkout, saved credentials, or a model provider. An optional local runtime
override is available in the DFSC configuration.

This preview requires a DFSC 1.0.x build with managed `webui`,
`local-ticket-v1`, and the frontend host SDK. The offline `frontends` API
does not launch the service or provide access to its host bridge. Older 1.0.x
builds may still expose the MCP tools without the WebUI button.

Start the service from the plugin's WebUI tab, using 8878 or a free custom
port, then choose Open WebUI. The original Catalyst settings page opens in
the right sidebar by default. The system browser is also supported. Stop or
restart it from the same tab; reopening a page does not start the service.

The managed page reads the authenticated account model catalog through the
frontend host SDK and can return a bounded setup summary to the bound Agent.
Startup identity is validated against the active installation receipt; a stale
or revoked settings binding no longer prevents the service from opening. If
settings cannot be read, the page opens in read-only unconfigured mode.
Only DFSC chooses the global model source, either Broker or Catalyst native
configuration, and asks for Broker authorization. Native provider, tool paths
and platform Cookie files remain editable in the DFSC plugin configuration; the
managed page is read-only for those settings on current 1.0.x builds. The two
sources never automatically fall back to each other. Refresh the page to load
newer settings and restart the current session in DFSC to apply saved changes.
API keys are write-only and are never returned to the page.

In DFSC mode the page opens with a model-mode overview. Broker is the default
preview, and the cards switch between Broker details and Catalyst native
provider settings. This overview does not change the host source selection;
the actual Broker or independent mode remains managed in the DFSC plugin
configuration.

On Windows, the managed one-click login flow resolves Chrome or Edge explicitly
and restores the real user directory variables only for the login browser
process. DFSC's managed child environment is intentionally minimal, so this
keeps the dedicated login window working without reading the user's regular
browser profile.

`npm run setup` remains the standalone setup page. It uses its own `.env` and
still offers Codex and Claude Code registration. It does not read or update
DFSC's settings.

## Verification boundary

On December 7, 2026, the Windows DFSC Plugin Frontends Preview build based
on `9c0edc21` passed native installation of the local bundled r4 package,
keyless startup, sidebar loading, rejection of unauthenticated settings
requests, Broker-only and independent-only configurations, session restart,
stale-draft rejection, port replacement, and stop. The earlier DFSC Plugin
WebUI Preview opened the same page but rejected the synthetic Broker
selection with `invalid-configuration`. These results apply only to those
test builds and fixtures, not to the public marketplace upgrade path,
live provider calls, or platform sign-in.

The current `local-ticket-v1` plus frontend-host-SDK page was also exercised
with a synthetic host bridge: account models were rendered, the independent
settings form was read-only, and desktop/390px layouts had no overflow.
