# Glama listing settings

Two ways to list this server on Glama. The **remote** one is simpler and does not need the Docker
env dance; the **local/Docker** one needs the two JSON fields below to agree exactly.

## Preferred: remote connector

The hosted endpoint is a real MCP server (Streamable HTTP) and answers MCP `initialize`:

```
https://pinin.ai/api/mcp
```

Auth: `Authorization: Bearer <pnn_live_… key>` on every request. `initialize` without it answers
`401` with a JSON-RPC error body (`-32001`, "Missing API key") — which is a live endpoint, not a
broken one.

This matches `server.json` → `remotes[0]`, so Glama's registry import picks it up with no build.

## Docker (stdio bridge) settings

| Field | Value |
|---|---|
| Build steps | *(none — the Dockerfile copies `bin/` onto `node:22-alpine`)* |
| CMD arguments | *(none — `ENTRYPOINT ["node", "bin/pinin-mcp.mjs"]`)* |
| Environment variables JSON schema | see below |
| Placeholder parameters | see below |

**Environment variables JSON schema** — a JSON Schema object:

```json
{
  "type": "object",
  "properties": {
    "PININ_API_KEY": {
      "type": "string",
      "description": "Pinin API key (pnn_live_...). Required: the bridge exits without a well-formed key."
    },
    "PININ_MCP_URL": {
      "type": "string",
      "default": "https://pinin.ai/api/mcp",
      "description": "MCP endpoint override. Leave empty for the default."
    },
    "PININ_MCP_DEBUG": {
      "type": "string",
      "default": "0",
      "description": "Set to 1 to trace protocol requests on stderr."
    }
  },
  "required": ["PININ_API_KEY"]
}
```

**Placeholder parameters** — a flat object whose values are **strings only**, keys exactly matching
the schema (this is the field the admin form rejects when it disagrees with the schema above):

```json
{
  "PININ_API_KEY": "pnn_live_placeholder_not_a_real_key",
  "PININ_MCP_URL": "https://pinin.ai/api/mcp",
  "PININ_MCP_DEBUG": "0"
}
```

Why these shapes:

- Placeholder values are strings — `0` as a number or `false` as a boolean fails the schema join.
- `PININ_API_KEY` must at least start with `pnn_live_`: the bridge refuses anything else before it
  ever forwards a request, so a `***` placeholder would make the container exit during the health
  check.
- Declaring `required: ["PININ_API_KEY"]` is honest: without it no tool can answer, because every
  request is forwarded to `https://pinin.ai/api/mcp`.

A placeholder key is not a working key. Glama's introspection may still land on a `401` from the
endpoint — that is the endpoint being correct, not a broken build.
