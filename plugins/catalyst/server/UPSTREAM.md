# Vendored DFSC Configuration Reader

`configuration.mjs` is an unmodified copy of the public `json-file-v1` reader from
`examples/plugins/config-starter/plugins/dfsc-config-example/server/configuration.mjs`
in `7oMB2006/desktop-for-step-code`.

The source pin for this copy is `7oMB2006/desktop-for-step-code@3a1f5acae97b19f227054dee9e2a4696b625c9ca`.
The upstream Git blob SHA is `23425b01e1ff3d42f1e3faf8f62b63a65a908146`, matching the local file.
Keep the reader, license and this provenance note together when updating it.

The reader is a configuration boundary, not a malicious-code sandbox. It binds
saved settings to the installed package fingerprint and requires an explicit
restart after changes.
