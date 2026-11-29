# Pinin MCP server

[![Listed in Awesome MCP Servers](https://sagargupta.online/awesome-mcp-servers/badge.svg)](https://github.com/Sagargupta16/awesome-mcp-servers)

**Restore old photographs from any MCP client.** This server exposes [Pinin](https://pinin.ai)'s
photo restoration API as MCP tools, so an agent can take a scanned family photo, queue a
restoration, follow the job to completion and hand back the finished image.

Pinin repairs damage — dust, scratches, tears, fading, mould staining — colorizes black-and-white
photographs, and upscales or deblurs soft scans. The work runs on Pinin's own models; this
repository is only the MCP client-side wiring.

- API docs and keys: <https://pinin.ai/developers>
- OpenAPI 3.1 description: <https://pinin.ai/openapi.json>
- Hosted product: <https://pinin.ai>

## Tools

| Tool | What it does |
|---|---|
| `pinin_health` | Is the API serving? No key required. |
| `list_modes` | The five modes and their credit cost. |
| `restore_photo` | Queue one photo from a public URL **or** a local file path. Supports `seed` for reproducible output and `dry_run` to price without spending credits. |
| `get_restoration` | Status, credits, image URLs, share link. |
| `wait_for_restoration` | Poll until completed/failed, with a timeout. |
| `list_restorations` | Recent jobs; `updated_since` for reconciling a poller. |
| `download_restoration` | Resolve the signed URL, optionally save the file. |
| `cancel_restoration` | Stop a job; unspent credits return to the account. |
| `get_account` | Plan, credit balance, batch/concurrency/rate limits. |
| `get_usage` | Totals, this month's credits, per-key and per-day breakdown. |

Modes: `all-in-one` (default), `dust-scratch`, `colorize`, `deblur-upscale`, `upscale-only`.
Every job costs credits from the account behind the key. Results are kept for **30 days**, then
deleted — download what you need, or keep the share link.

## Install

Requires Python 3.10+ and [uv](https://docs.astral.sh/uv/).

```bash
# run straight from git, no install step
PININ_API_KEY=pk_live_... uvx --from git+https://github.com/UmbertoBiz/pinin-mcp pinin-mcp

# or install it into your environment
uv tool install --from git+https://github.com/UmbertoBiz/pinin-mcp pinin-mcp
```

Or with Docker (stdio — pass `-i` and the key):

```bash
docker build -t pinin-mcp .
docker run -i --rm -e PININ_API_KEY=pk_live_... pinin-mcp
```

Or from a checkout:

```bash
git clone https://github.com/UmbertoBiz/pinin-mcp
cd pinin-mcp
uv venv && uv pip install -e .
uv run pinin-mcp
```

## Configure your client

Get a key at <https://pinin.ai/developers> with the scopes `restorations:read` and
`restorations:write`.

**Claude Desktop** (`claude_desktop_config.json`) or any client that takes an `mcpServers` block:

```json
{
  "mcpServers": {
    "pinin": {
      "command": "uvx",
      "args": ["--from", "git+https://github.com/UmbertoBiz/pinin-mcp", "pinin-mcp"],
      "env": { "PININ_API_KEY": "pk_live_..." }
    }
  }
}
```

**Claude Code / Cursor / VS Code** — same command and args:

```bash
claude mcp add pinin --env PININ_API_KEY=pk_live_... -- uvx --from git+https://github.com/UmbertoBiz/pinin-mcp pinin-mcp
```

### Environment

| Variable | Default | Purpose |
|---|---|---|
| `PININ_API_KEY` | — | Required for every tool except `pinin_health`. |
| `PININ_BASE_URL` | `https://pinin.ai/api/v1` | Point at another environment. |
| `PININ_API_VERSION` | unset | Pin the API version (`X-Pinin-Api-Version`). |

## What a session looks like

> "Restore this photo of my grandmother — it has a tear across the corner and it's black and white."

1. `list_modes` → `all-in-one` repairs damage and colorizes in one pass, 1 credit.
2. `restore_photo(image_path="/Users/me/scan.jpg", mode="all-in-one")` → `{"id": "...", "status": "pending"}`
3. `wait_for_restoration(restoration_id="...")` → `{"status": "completed", "images": {...}}`
4. `download_restoration(restoration_id="...", output_path="./grandma.jpg")`

## Design notes

- **One place knows the HTTP contract.** `client.py` owns auth, version pinning, the error
  envelope and `request_id` surfacing. Tools stay a few lines each, so a new endpoint is a
  method plus a decorator.
- **Errors keep the wire code.** The API asks clients to branch on `error.code`, never on message
  text; `PininError` carries `status`, `code` and `request_id` so an agent can react correctly
  (e.g. `restoration_expired` → ask for a re-run, not a retry).
- **Inline uploads are bounded.** Local files are sent as base64 up to 20 MB; larger files are
  refused with a message that says to pass a public `image_url` instead, because the API caps the
  inline body.
- **No secrets on disk.** The key comes from the environment only.

## License

MIT — this server's code. Pinin itself is a proprietary, hosted service; nothing here relicenses
it, and using the API requires an account and is governed by <https://pinin.ai/terms-conditions>.
