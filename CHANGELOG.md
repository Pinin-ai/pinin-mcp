# Changelog

All notable changes to `pinin-mcp`. Format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versions follow [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [1.2.2] — 2026-12-03

### Fixed

- The bridge reports the build it actually is. `--version`, the `User-Agent` sent to
  the API and the `serverInfo` returned at handshake now all read `package.json`
  instead of a constant last touched in 1.1.0, and the bundled snapshot's server
  version no longer overrides it. Clients were told `pinin-mcp 1.1.0`, and
  `serverInfo.version` said `1.0.0`, on every release since.

## [1.2.1] — 2026-12-03

### Fixed

- Publishing signs a provenance attestation again. 1.2.0 went out through the
  `NPM_TOKEN` fallback, and npm only implies provenance for trusted publishing, so
  that version carries no attestation while every earlier one does. The workflow now
  passes `--provenance` explicitly, on both credential paths.

### Notes

- No functional difference from 1.2.0; this release exists to restore the
  attestation. Both versions were published with a token because npm rejects the
  immutable OIDC subject claims GitHub now issues for this account
  ([npm/cli#9969](https://github.com/npm/cli/issues/9969)). The fallback step and the
  secret are removed once that is fixed.

## [1.2.0] — 2026-12-03

### Changed

- The repository and the MCP registry namespace moved to the **Pinin-ai** organisation:
  `io.github.UmbertoBiz/pinin` → `io.github.Pinin-ai/pinin`. The package name on npm is
  unchanged, so `npx -y pinin-mcp` and existing installs keep working; only the registry
  identity is new. The old namespace stays frozen at 1.1.3.
- `repository`, `bugs` and the icon URL point at `github.com/Pinin-ai/pinin-mcp`, and
  `glama.json` lists the organisation as maintainer.

## [1.1.3] — 2026-11-30

### Added

- `icon` on the registry record — the 400×400 brand mark at
  `assets/logo-400.png`. Directories that mirror the official registry (mcptry,
  Glama, the Docker catalog importers) had a grey placeholder until now.

### Changed

- The hosted endpoint stopped sending `WWW-Authenticate: Bearer` on its 401.
  That header is the OAuth discovery signal, so clients looked for
  authorization-server metadata that does not exist and directory checkers
  classified an API-key server as OAuth. The public 401 now carries
  `X-Auth-Scheme: api-key` and the docs URL instead.

## [1.1.2] — 2026-11-30

### Changed

- The registry record has a title (`Pinin`) and says what the service actually costs: an Enterprise
  plan, one credit per restoration. Directories that mirror the record inherit both.
- `PININ_API_KEY` is declared `isRequired: false`, which it has been in behaviour since 1.1.0. The
  1.1.1 record was published before that correction, so this release carries it.

### Added

- `.github/workflows/publish-mcp.yml` — publishes `server.json` to the official MCP Registry on
  every version tag, or by hand, using GitHub OIDC (`mcp-publisher login github-oidc` and a
  cosign-verified binary). No stored token. It waits for the npm tarball at that version to exist
  first, because the registry verifies `mcpName` against the published package.
- `llms-install.md` — the install file directories and coding agents open: both connection modes,
  key acquisition, the eight tools with their costs, and the failure modes worth knowing.
- `lhm.plugin.json` — the LobeHub Marketplace owner declaration, captured from the bridge itself
  with `lhm plugin init --stdio`, so it lists the eight tools with their real schemas.
- `assets/logo-400.png` — the 400×400 mark that directory listings ask for.

## [1.1.1] — 2026-11-29

### Added

- `mcpName` in `package.json`, which is what lets the official MCP Registry verify that the
  package on npm and the registry entry are the same server. The registry entry now lists both
  transports: stdio through `npx -y pinin-mcp` and Streamable HTTP at `https://pinin.ai/api/mcp`.

### Changed

- Releases publish through npm trusted publishing (OIDC). No publish token exists, so there is
  nothing to rotate and nothing that stops working when npm retires 2FA-bypass tokens in
  January 2027.

## [1.1.0] — 2026-11-29

### Fixed

- **The bridge no longer exits when the key is missing or malformed.** It used to `fatal()` on line one, so a
  client with an unset variable saw only `Connection closed`, and a directory that containerises the repo
  captured no tools at all. The process now starts, warns on stderr, and answers the handshake from the bundled
  catalogue; `tools/call` returns a `-32001` error naming `PININ_API_KEY`.
- **A `build` script exists**, because Glama generates its own Dockerfile and always runs `pnpm install &&
  pnpm run build`. Without the script the image step died `ERR_PNPM_NO_SCRIPT` before anything was captured.

### Added

- **`tools.snapshot.json`** — the hosted catalogue (serverInfo, instructions, eight tool definitions with output
  schemas), regenerated with `node scripts/snapshot-tools.mjs` against the live endpoint and shipped in the
  package. `tools/list` prefers the endpoint and falls back to the snapshot.
- **`initialize` is answered locally**, with protocol-version negotiation across 2024-11-05, 2025-03-26 and
  2025-06-18 — no round trip at startup, and no way for the handshake to fail on the network.
- **Bridge suite grew to 23 assertions**, including the no-key contract, the snapshot fallback and the
  unreachable-endpoint fallback.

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

[Unreleased]: https://github.com/Pinin-ai/pinin-mcp/compare/v1.2.2...HEAD
[1.2.2]: https://github.com/Pinin-ai/pinin-mcp/releases/tag/v1.2.2
[1.2.1]: https://github.com/Pinin-ai/pinin-mcp/releases/tag/v1.2.1
[1.2.0]: https://github.com/Pinin-ai/pinin-mcp/releases/tag/v1.2.0
[1.0.0]: https://github.com/Pinin-ai/pinin-mcp/releases/tag/v1.0.0
