# Installing Pinin (MCP)

Pinin restores photographs over MCP: damage repair, colorization, deblurring and
upscaling. This repository is the local bridge; the restoration runs on Pinin's
hosted API, so a free-to-create key is required to call a tool (the tool list
itself is readable without one).

You need Node 18.17 or newer. Two ways in — pick the first unless the client only
supports remote servers.

## 1. Local, over stdio (Claude Desktop, Claude Code, Cursor, Cline, VS Code)

```json
{
  "mcpServers": {
    "pinin": {
      "command": "npx",
      "args": ["-y", "pinin-mcp"],
      "env": { "PININ_API_KEY": "pnn_live_…" }
    }
  }
}
```

Run it by hand to check the install:

```bash
PININ_API_KEY=pnn_live_… npx -y pinin-mcp --version   # prints "pinin-mcp 1.1.x"
```

The process is a bridge: it answers on stdin/stdout and never writes to stdout
except JSON-RPC. A wrong or missing key is a warning on stderr, and tool calls
return a readable error instead of killing the connection.

## 2. Remote, streamable HTTP (hosted, nothing to install)

- URL: `https://pinin.ai/api/mcp`
- Header: `Authorization: Bearer pnn_live_…`

```json
{
  "mcpServers": {
    "pinin": {
      "type": "http",
      "url": "https://pinin.ai/api/mcp",
      "headers": { "Authorization": "Bearer pnn_live_…" }
    }
  }
}
```

## Getting a key

1. Open https://pinin.ai/developers and sign in.
2. Create an API key on the Enterprise plan — a read-scope key is enough for
   listing and reading, a restore key is needed to queue work.
3. Copy it once: it is shown a single time and starts with `pnn_live_`.

## Environment

| Variable | Required | Meaning |
|---|---|---|
| `PININ_API_KEY` | to call tools | Enterprise API key (`pnn_live_…`) |
| `PININ_MCP_URL` | no | Override the endpoint. Default `https://pinin.ai/api/mcp` |
| `PININ_MCP_DEBUG` | no | `1` prints protocol traces on stderr |

## Verifying it works

Ask the agent for the modes — that call is free and needs no credits:

> List the Pinin restoration modes.

It should call `pinin_list_modes` and return five modes with their credit costs.
Then a real job:

> Restore https://example.com/scan.jpg — tell me when it's done and give me the link.

Expected sequence: `pinin_restore_photo` → `pending`, `pinin_get_restoration`
(honouring `retry_after`) → `completed`, `pinin_download_restoration` → signed URL.

## The eight tools

| Tool | Cost | What it does |
|---|---|---|
| `pinin_list_modes` | free | The modes this account can request, with credit costs |
| `pinin_get_account` | free | Plan, balance, batch cap, concurrency, rate limits |
| `pinin_get_usage` | free | Totals, current month, per-key and per-day usage |
| `pinin_restore_photo` | 1 credit per image | Queue a restoration (single, base64, or up to 100 URLs) |
| `pinin_get_restoration` | free | One job: status, credits, signed URLs when complete |
| `pinin_list_restorations` | free | Page through jobs; `updated_since` sweeps changes |
| `pinin_download_restoration` | free | Re-sign the download link of a completed job |
| `pinin_cancel_restoration` | free | Cancel a job that has not started; nothing is charged |

Credits are charged when a job settles and refunded automatically if it fails.
Files are retained for 30 days.

## Failure modes worth knowing

| Symptom | Cause | Fix |
|---|---|---|
| `-32001 PININ_API_KEY is required` | Key missing or not `pnn_live_…` in the server env | Set the variable, restart the client |
| `401` from a tool call | Key revoked or wrong environment | Create a new key at pinin.ai/developers |
| `403 insufficient_scope` | Key lacks the scope for that tool | Add `restorations:read` / restore scope to the key |
| `402`/plan error on restore | No credits or plan inactive | Check `pinin_get_account` for balance and status |
| `too_late_to_cancel` | The pipeline already picked the job up | The credit stands; nothing to do |
| Tools listed but every call fails | Client env not passed to the process | Verify `PININ_API_KEY` reaches the spawned process |

Docs: https://pinin.ai/developers/docs · Tools reference: `docs/tools.md`
