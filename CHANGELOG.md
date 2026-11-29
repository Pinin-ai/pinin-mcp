# Changelog

All notable changes to `pinin-mcp`. Format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versions follow [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [1.0.0] — 2026-11-29

First public release. The MCP endpoint at `https://pinin.ai/api/mcp`, and the stdio bridge that reaches it.

### Added

- **Hosted MCP endpoint** — stateless Streamable HTTP at `https://pinin.ai/api/mcp`. `POST` only; `GET` and `DELETE` answer `405` with `Allow: POST, OPTIONS`. No sessions, no SSE.
- **Eight tools** — `pinin_restore_photo`, `pinin_get_restoration`, `pinin_list_restorations`, `pinin_download_restoration`, `pinin_cancel_restoration`, `pinin_get_account`, `pinin_get_usage`, `pinin_list_modes`. Declared by the service, so a client sees an upstream addition without upgrading.
- **stdio bridge** (`pinin-mcp`) — reads JSON-RPC on stdin, forwards it to the endpoint with `PININ_API_KEY`, writes the answer to stdout. `PININ_MCP_URL` overrides the endpoint; `PININ_MCP_DEBUG=1` adds stderr diagnostics.
- **Signed downloads reported as results** — a `302` from the API carries the URL in `Location`; the bridge returns it as `{ object: "download", url, expires_at }` rather than treating a redirect as an empty error.
- **Key-shape pre-check** — a value that cannot be a Pinin key is refused before any upstream request, so a typo costs nothing.
- **Bridge suite** (`npm test`) — 15 assertions, run by spawning the real bridge against a local stand-in for the endpoint: handshake, `tools/list`, a tool call in both directions, a relayed JSON-RPC error, a relayed 401, and the key appearing in no output.
- **Documentation** — [tools](docs/tools.md), [clients](docs/clients.md), [errors](docs/errors.md), [pricing and limits](docs/pricing-and-limits.md).
- **Registry manifest** — `server.json`, validated against the official MCP registry schema, publishing the remote endpoint.

### Notes

- Requires an Enterprise plan and a positive credit balance. One credit per image; refunded when a job fails.
- Retention is 30 days from submission; every job reports `expires_at`.

[Unreleased]: https://github.com/UmbertoBiz/pinin-mcp/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/UmbertoBiz/pinin-mcp/releases/tag/v1.0.0
