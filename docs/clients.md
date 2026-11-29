# Clients

One of these is right. The endpoint is the same in all of them; only the config shape differs.

| Client | Transport | Config |
|---|---|---|
| [Claude Desktop](#claude-desktop) | stdio via `npx` | `claude_desktop_config.json` |
| [Claude Code](#claude-code) | stdio via `npx` | one command |
| [Cursor](#cursor) | stdio via `npx` | `~/.cursor/mcp.json` |
| [VS Code](#vs-code) | stdio via `npx` | `.vscode/mcp.json` |
| [Cline](#cline) | stdio via `npx` | `cline_mcp_settings.json` |
| [Windsurf](#windsurf) | stdio via `npx` | `mcp_config.json` |
| [Continue](#continue) | stdio via `npx` | `config.yaml` |
| [Zed](#zed) | stdio via `npx` | `settings.json` |
| [Docker](#docker) | stdio in a container | `docker run -i` |
| [Remote HTTP](#remote-http-no-bridge) | Streamable HTTP | client-dependent |

Everything below assumes `pnn_live_your_key_here` stands in for a real Enterprise key from <https://pinin.ai/developers>.

---

## Claude Desktop

`~/Library/Application Support/Claude/claude_desktop_config.json` (macOS)
`%APPDATA%\Claude\claude_desktop_config.json` (Windows)

```json
{
  "mcpServers": {
    "pinin": {
      "command": "npx",
      "args": ["-y", "pinin-mcp"],
      "env": { "PININ_API_KEY": "pnn_live_your_key_here" }
    }
  }
}
```

Quit the app completely — a window close is not a restart — and reopen it. The tools appear under the tools icon in the composer.

---

## Claude Code

```bash
claude mcp add pinin --env PININ_API_KEY=pnn_live_your_key_here -- npx -y pinin-mcp
```

Add `--scope project` to write it into `.mcp.json` for everyone on the repository, or `--scope user` for every project on the machine. `claude mcp list` shows what is connected.

---

## Cursor

`~/.cursor/mcp.json` (global) or `.cursor/mcp.json` (per project):

```json
{
  "mcpServers": {
    "pinin": {
      "command": "npx",
      "args": ["-y", "pinin-mcp"],
      "env": { "PININ_API_KEY": "pnn_live_your_key_here" }
    }
  }
}
```

Or through the UI: **Settings → MCP → Add new MCP server**, transport `command`, then restart Cursor. The tools show up in Agent mode, not in Ask.

---

## VS Code

`.vscode/mcp.json` in the workspace, or **MCP: Add Server** from the command palette:

```json
{
  "servers": {
    "pinin": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "pinin-mcp"],
      "env": { "PININ_API_KEY": "pnn_live_your_key_here" }
    }
  }
}
```

The key is `servers` here, not `mcpServers`. VS Code writes the file with `inputs` if you ask it for the key interactively — that is a prompt-backed variable, and it keeps the key out of the file. Use it if you commit `.vscode/`.

---

## Cline

`cline_mcp_settings.json` — reachable from the MCP Servers panel → *Configure MCP Servers*:

```json
{
  "mcpServers": {
    "pinin": {
      "command": "npx",
      "args": ["-y", "pinin-mcp"],
      "env": { "PININ_API_KEY": "pnn_live_your_key_here" },
      "disabled": false,
      "autoApprove": ["pinin_get_restoration", "pinin_get_account", "pinin_list_modes"]
    }
  }
}
```

`autoApprove` is worth setting to the read-only tools: a restore that polls itself to completion otherwise needs a click per poll.

---

## Windsurf

`~/.codeium/windsurf/mcp_config.json`:

```json
{
  "mcpServers": {
    "pinin": {
      "command": "npx",
      "args": ["-y", "pinin-mcp"],
      "env": { "PININ_API_KEY": "pnn_live_your_key_here" }
    }
  }
}
```

Also reachable from **Cascade → MCP → Configure**.

---

## Continue

`~/.continue/config.yaml`:

```yaml
mcpServers:
  - name: pinin
    command: npx
    args:
      - "-y"
      - pinin-mcp
    env:
      PININ_API_KEY: pnn_live_your_key_here
```

---

## Zed

`~/.config/zed/settings.json`:

```json
{
  "context_servers": {
    "pinin": {
      "command": {
        "path": "npx",
        "args": ["-y", "pinin-mcp"],
        "env": { "PININ_API_KEY": "pnn_live_your_key_here" }
      }
    }
  }
}
```

Zed calls them context servers and shows them in the assistant panel.

---

## Docker

For a sandboxed or hermetic setup — the image is a Node base with one file in it, no install step:

```bash
docker build -t pinin-mcp .
docker run -i --rm -e PININ_API_KEY=pnn_live_your_key_here pinin-mcp
```

`-i` keeps stdin open, which is the transport. Then point a client at the container:

```json
{
  "mcpServers": {
    "pinin": {
      "command": "docker",
      "args": ["run", "-i", "--rm", "-e", "PININ_API_KEY", "pinin-mcp"],
      "env": { "PININ_API_KEY": "pnn_live_your_key_here" }
    }
  }
}
```

The key is passed by name, so it never appears in `docker ps`.

---

## Remote HTTP (no bridge)

Any client with native Streamable HTTP support can talk to the endpoint directly. Two things matter: the URL, and the `Authorization` header.

```json
{
  "mcpServers": {
    "pinin": {
      "type": "http",
      "url": "https://pinin.ai/api/mcp",
      "headers": { "Authorization": "Bearer pnn_live_your_key_here" }
    }
  }
}
```

Claude Code:

```bash
claude mcp add --transport http pinin https://pinin.ai/api/mcp \
  --header "Authorization: Bearer pnn_live_your_key_here"
```

Verify it from a shell:

```bash
curl -s https://pinin.ai/api/mcp \
  -H "Authorization: Bearer $PININ_API_KEY" \
  -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' | head -c 400
```

### What the endpoint expects

| | |
|---|---|
| Method | `POST` only. `GET` and `DELETE` answer `405` with `Allow: POST, OPTIONS`. |
| Content type | `application/json`. `Accept` may be `application/json` or `application/json, text/event-stream`. |
| Auth | `Authorization: Bearer pnn_live_…` or `X-API-Key: pnn_live_…` |
| Sessions | None. No `Mcp-Session-Id`, no SSE stream, no server state. |
| Notifications | `202`, empty body. |
| CORS | Allowed from any origin, for browser-based clients. |

---

## Environment variables

| Variable | Default | Purpose |
|---|---|---|
| `PININ_API_KEY` | — | Required. The Enterprise key. |
| `PININ_MCP_URL` | `https://pinin.ai/api/mcp` | Send the bridge somewhere else — a proxy, or a local endpoint during development. |
| `PININ_MCP_DEBUG` | unset | `1` writes request/response diagnostics to stderr. Never to stdout, and never the key. |

---

## If a tool does not appear

1. **The key is the usual cause.** A missing `PININ_API_KEY` still lists eight tools, because `tools/list` needs no upstream call; every call then fails with `401`. Check `pinin_get_account` first.
2. **`npx` did not find the package.** Run `npx -y pinin-mcp --help` in a terminal. It prints usage and exits, which proves the package resolves.
3. **The client did not restart.** Claude Desktop and Cursor both read the config once, at launch.
4. **Node is too old.** `node --version` must be ≥ 18.17.

Dial `PININ_MCP_DEBUG=1` for anything stranger: the bridge narrates each upstream call on stderr.
