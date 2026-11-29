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
  "PININ_API_KEY": "pnn_live_REPLACE_WITH_READ_ONLY_KEY",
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

Paste a **real, read-only** key here (`restorations:read`; `initialize` and `tools/list` spend no
credits). A dummy placeholder lets the container start but leaves Glama with zero captured tools, which
is what keeps the quality tier "not graded" and the discovery score at the floor.


## Why the score is low, and what actually moves it

Glama's score is **70% tool-definition quality (TDQS) + 30% server coherence** — and it can only
score what it can capture. For this server that means Glama must reach `tools/list`, which the remote
endpoint answers only with a valid key. Until it can, the listing reads:

> *"This server does not currently have a deployable release on Glama."*

Two consequences:

- **Placeholders are not optional ceremony.** They are the credentials Glama uses when it builds and
  probes the server. With `required: []` and `{}` the build cannot capture a single tool, so the
  quality tier stays ungraded and discoverability stays near the floor.
- **The lever is a read-only key.** Create a dedicated key at <https://pinin.ai/developers> with the
  `restorations:read` scope only (no credits are spent by `tools/list` and `initialize`) and paste it as
  the `PININ_API_KEY` placeholder. That is the difference between "ungraded" and a real tier.

What the six TDQS dimensions weigh, so the tool descriptions can be rewritten against the rubric:

| Dimension | Weight |
|---|---|
| Purpose clarity (verb + resource + scope, one sentence) | 25% |
| Usage guidelines (when to use, when not, which sibling instead) | 20% |
| Behavioural transparency (side effects, idempotency, destructiveness) | 20% |
| Parameter semantics (names, types, enums, constraints) | 15% |
| Conciseness and structure | 10% |
| Contextual completeness (everything needed, no external lookup) | 10% |

The server-level number is `0.6 × mean + 0.4 × min`, so **one lazy tool caps the whole tier**. Tiers:
A ≥ 3.5, B ≥ 3.0, C ≥ 2.0.
