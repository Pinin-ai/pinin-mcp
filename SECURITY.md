# Security policy

## Reporting a vulnerability

Email **security@pinin.ai** with a description and, if you have one, a proof of concept. Please do not open a public issue for a security problem.

You can expect an acknowledgement within two business days and a decision on severity within five. If the report concerns the hosted service (keys, credits, retention, the API itself) rather than this client, say so — it reaches the same people but is triaged against the API's threat model.

## Scope

In scope:

- The bridge in `bin/pinin-mcp.mjs` — anything that leaks `PININ_API_KEY`, writes it to disk, puts it on stdout, or lets a crafted JSON-RPC message reach an unintended host.
- Documentation that would lead a user to expose a key, for example a config example with a real key in it.
- The GitHub workflows in this repository.

Out of scope:

- The hosted service, its models and its pricing. Report to security@pinin.ai anyway, but the fix will not be in this repository.
- Missing hardening on your own machine (a world-readable config file, a key in shell history).
- Denial of service by sending very large inputs to your own installation.

## What this client does with your key

| | |
|---|---|
| Where it is read from | `PININ_API_KEY`, once at startup |
| Where it is stored | Nowhere. Not a cache, not a log, not a temp file |
| Where it is sent | The `Authorization` header of requests to `PININ_MCP_URL` (default `https://pinin.ai/api/mcp`) |
| Where it could leak | A client that logs your environment, which is outside this repository's control |

The bridge writes diagnostics (with `PININ_MCP_DEBUG=1`) to **stderr**, never stdout, and never includes the key. Stdout carries JSON-RPC frames and nothing else, because a stray line there corrupts the protocol stream.

## Supported versions

The latest published version. This bridge is a single file; fixes ship as a new release rather than a backport.
