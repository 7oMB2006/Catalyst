# Vendored DFSC Components

## Host Client

`host-client/client.mjs`, `host-client/protocol.mjs` and `host-client/LICENSE` are
copied from the DFSC StepAudio 0.4.2 community resource at
`plugins/dfsc-stepaudio/src/lib/host-client/` in
`7oMB2006/dfsc-community-plugins`. That protocol revision adds `model.image`,
per-capability independent routing and `independentTools`; older BVR host-client
copies do not satisfy Catalyst's `dfsc.host.json`.

## Frontend SDK

`runtime/web/setup/dfsc-frontend.mjs` is copied from
`examples/plugins/frontend-sdk/dfsc-frontend.mjs` in
`7oMB2006/desktop-for-step-code` at commit
`8f7fed6a328f1b888a015bf3490bbd514ac9757d`. It is MIT licensed and only
wraps the host-provided frontend bridge; it does not grant permissions or
choose an account.

## Configuration Reader

`configuration.mjs` is derived from the public `json-file-v1` reader from
`examples/plugins/config-starter/plugins/dfsc-config-example/server/configuration.mjs`
in `7oMB2006/desktop-for-step-code`. Catalyst adds `installation()` using the
current DFSC/StepAudio 0.4.2 pattern so managed WebUI startup validates the
active installation receipt without requiring a stale settings binding.
`current()` retains the upstream binding and configuration checks.

The source pin for this copy is `7oMB2006/desktop-for-step-code@3a1f5acae97b19f227054dee9e2a4696b625c9ca`.
The upstream Git blob SHA is `23425b01e1ff3d42f1e3faf8f62b63a65a908146`, matching the local file.
Keep the reader, license and this provenance note together when updating it.

The reader is a configuration boundary, not a malicious-code sandbox. It binds
saved settings to the installed package fingerprint and requires an explicit
restart after changes.
