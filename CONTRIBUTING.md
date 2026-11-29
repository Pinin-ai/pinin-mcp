# Contributing

The fastest useful pull request here is a bug report with the JSON-RPC exchange that produced it. The second fastest is one of the two rules below being broken somewhere.

## Two rules

1. **Never log, echo or persist `PININ_API_KEY`.** Not in an error message, not in a debug line, not in a test fixture that looks like a real key. A test that needs a key uses an obvious fake — `pnn_live_feedfacefeedfacefeedfacefeedface`.
2. **Never reimplement a tool.** The bridge forwards; it does not decide. A tool call is an HTTPS request to `https://pinin.ai/api/mcp` and the answer is what comes back. If a behaviour is wrong, it is wrong in the service, and a local patch would be a second implementation of the credit model.

Those two rules are why the whole client is 200 lines and why a refusal from the API arrives in the API's own words.

## Running the tests

```bash
git clone https://github.com/UmbertoBiz/pinin-mcp.git
cd pinin-mcp
npm test
```

`npm test` spawns the real bridge as a child process against a local HTTP server that answers the way the endpoint does. It asserts the parts that matter: handshake, `tools/list`, a tool call in both directions, a JSON-RPC error passing through untouched, a 401 passing through untouched, and that the key appears in no output.

No key, no network, no account — the suite runs in a second, and it is the only thing CI runs. For a real check against the live endpoint, use [`examples/node-quickstart.mjs`](examples/node-quickstart.mjs): without `--restore` it only reads, and it never runs in CI.

## Adding a tool

Don't — not here. Tools are declared by the service at `https://pinin.ai/api/mcp`; `tools/list` is forwarded, so a tool added upstream appears in every client without a release of this package. If you believe a tool is missing, open an issue describing the job you are trying to do.

## Style

- Node ≥ 18.17, no dependencies. The `dependencies` block in `package.json` is empty and should stay that way: a bridge that needs a supply chain to move JSON on a pipe is a bridge that can break in a way nobody can debug.
- `.mjs`, not TypeScript. One file, readable top to bottom.
- Errors that a user sees name the thing that is wrong and what to do about it.
- stderr for diagnostics. stdout is protocol.

## Commit messages

Conventional prefixes (`feat:`, `fix:`, `docs:`, `test:`, `chore:`), imperative subject, and a body that explains the failure the change prevents. "Fix bug" is not a commit message.

## Pull requests

- One concern per pull request.
- `npm test` green.
- If the change alters anything a user sees, update the README or the relevant file in `docs/`.
