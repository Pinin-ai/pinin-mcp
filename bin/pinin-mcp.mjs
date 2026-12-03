#!/usr/bin/env node
/**
 * `pinin-mcp` — the local half of Pinin's MCP server.
 *
 * It is a bridge, not a second server. Claude Desktop, Claude Code, Cursor and
 * VS Code launch a local process and speak JSON-RPC on stdin/stdout; the tools,
 * the schemas and every decision live at `https://pinin.ai/api/mcp`, so there is
 * exactly one place to change a tool and no way for the two to disagree.
 *
 * One rule shapes the whole file: **the process starts and answers, always.**
 * A missing or malformed key used to end the process at line one, which turned a
 * configuration mistake into "Connection closed" in the client — and into an
 * image that never builds anywhere a directory runs the server for itself. Now
 * `initialize` and `tools/list` are answered from a snapshot of the hosted
 * catalogue shipped beside this file, and only `tools/call` needs the key, where
 * a missing key is a tool error the agent can read and explain.
 *
 * Security shape:
 *   - The key comes from the environment and is attached to the outbound request
 *     only. It is never written to stdout (which is the protocol channel), never
 *     logged, and never included in an error message.
 *   - stdout carries JSON-RPC and nothing else. One stray `console.log` corrupts
 *     the stream; diagnostics go to stderr.
 *   - Input lines are bounded, so a runaway client cannot exhaust memory.
 *
 * Env:
 *   PININ_API_KEY   optional for listing, required for tool calls — a `pnn_live_…`
 *                   key from https://pinin.ai/developers
 *   PININ_MCP_URL   optional — defaults to https://pinin.ai/api/mcp
 *   PININ_MCP_DEBUG optional — "1" for protocol traces on stderr (no key, ever)
 */

import { createRequire } from 'node:module';
import process from 'node:process';
import { readFileSync } from 'node:fs';

const DEFAULT_URL = 'https://pinin.ai/api/mcp';
const MAX_LINE_BYTES = 1024 * 1024;
const MAX_MESSAGE_BYTES = 1024 * 1024;
const REQUEST_TIMEOUT_MS = 60_000;
const SUPPORTED_PROTOCOLS = ['2024-11-05', '2025-03-26', '2025-06-18'];
const LATEST_PROTOCOL = '2025-06-18';

// The bridge reports the version of the package it shipped in, not a constant that
// has to be remembered at release time.
const version = createRequire(import.meta.url)('../package.json').version;
const debug = process.env.PININ_MCP_DEBUG === '1';

/** Write, and exit only once the write has flushed. */
const flushExit = (code, text) => process.stdout.write(text, () => process.exit(code));

function trace(...parts) {
  if (!debug) return;
  process.stderr.write(`[pinin-mcp] ${parts.join(' ')}\n`);
}

function note(message) {
  process.stderr.write(`pinin-mcp: ${message}\n`);
}

const API_KEY = (process.env.PININ_API_KEY ?? '').trim();
const ENDPOINT = (process.env.PININ_MCP_URL ?? DEFAULT_URL).trim();
// A key is only usable if it looks like ours. Anything else counts as absent
// rather than fatal: the process still has to start, list its tools and hand the
// client a legible error.
const HAS_KEY = API_KEY.startsWith('pnn_live_');

/**
 * The catalogue, committed beside this file and regenerated against the live
 * endpoint with `node scripts/snapshot-tools.mjs`. It is what makes `initialize`
 * and `tools/list` answerable with no credential at all.
 */
function loadSnapshot() {
  try {
    const parsed = JSON.parse(readFileSync(new URL('../tools.snapshot.json', import.meta.url), 'utf8'));
    if (!parsed || !Array.isArray(parsed.tools)) return null;
    return parsed;
  } catch (error) {
    note(`could not read tools.snapshot.json (${error?.code ?? 'unknown'}); listings will need a key`);
    return null;
  }
}

const SNAPSHOT = loadSnapshot();

const args = process.argv.slice(2);
if (args.includes('--help') || args.includes('-h')) {
  flushExit(
    0,
    [
      'pinin-mcp — Model Context Protocol server for Pinin photo restoration',
      '',
      'Usage:',
      '  PININ_API_KEY=pnn_live_… npx -y pinin-mcp',
      '',
      'Environment:',
      '  PININ_API_KEY    Required to call a tool. The server starts and lists its',
      '                   tools without one. A pnn_live_… key (Enterprise plan).',
      '  PININ_MCP_URL    optional. Defaults to https://pinin.ai/api/mcp',
      '  PININ_MCP_DEBUG  optional. Set to 1 for stderr traces.',
      '',
      'Claude Desktop (~/Library/Application Support/Claude/claude_desktop_config.json):',
      '  { "mcpServers": { "pinin": { "command": "npx",',
      '      "args": ["-y", "pinin-mcp"],',
      '      "env": { "PININ_API_KEY": "pnn_live_…" } } } }',
      '',
    ].join('\n'),
  );
}
if (args.includes('--version') || args.includes('-v')) {
  flushExit(0, `pinin-mcp ${version}\n`);
}

if (!HAS_KEY) {
  note(
    API_KEY
      ? 'PININ_API_KEY does not look like a Pinin key (they start with pnn_live_). Tool calls will fail; listings are answered locally.'
      : 'PININ_API_KEY is not set. Tool calls will fail; listings are answered locally.',
  );
}

let inFlight = 0;
let pendingWrites = 0;
let stdinClosed = false;
let exiting = false;

/**
 * Exit only once stdout has actually flushed.
 *
 * On Windows, calling `process.exit()` while a pipe write is still pending
 * aborts the process with 0xC0000409 — the client sees a crash instead of a
 * clean close. Counting the writes and exiting from their callbacks is the fix.
 */
function maybeExit() {
  if (exiting || !stdinClosed || inFlight > 0 || pendingWrites > 0) return;
  exiting = true;
  // Let the event loop drain by itself. An explicit process.exit() here aborts
  // the process on Windows (0xC0000409) while undici's keep-alive socket and the
  // pipe write are still in flight, and the client reads that as a crash.
  process.exitCode = 0;
  process.stdin.pause();
  // Nothing should hold the loop open at this point; if something does, a hard
  // stop after a grace period is still better than a bridge that never closes.
  setTimeout(() => process.exit(0), 3000).unref();
}

/** Every byte the protocol channel emits goes through here. */
function out(text) {
  pendingWrites += 1;
  process.stdout.write(text, () => {
    pendingWrites -= 1;
    maybeExit();
  });
}

function reply(id, result) {
  out(`${JSON.stringify({ jsonrpc: '2.0', id: id ?? null, result })}\n`);
}

function replyError(id, code, message) {
  out(`${JSON.stringify({ jsonrpc: '2.0', id: id ?? null, error: { code, message } })}\n`);
}

/** One HTTP round trip to the hosted endpoint. */
async function relay(message) {
  const response = await fetch(ENDPOINT, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${API_KEY}`,
      'content-type': 'application/json',
      accept: 'application/json',
      'user-agent': `pinin-mcp-local/${version}`,
    },
    body: JSON.stringify(message),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  const text = await response.text();
  trace(`${response.status} ${text.length}B`);
  return { status: response.status, text };
}

/** The handshake, answered without a network call or a credential. */
function localInitialize(message) {
  const requested = message?.params?.protocolVersion;
  return {
    protocolVersion: SUPPORTED_PROTOCOLS.includes(requested) ? requested : LATEST_PROTOCOL,
    capabilities: SNAPSHOT?.capabilities ?? { tools: { listChanged: false } },
    serverInfo: {
      ...(SNAPSHOT?.serverInfo ?? { name: 'pinin', title: 'Pinin', websiteUrl: 'https://pinin.ai/developers/docs' }),
      // The snapshot records what the endpoint answered when it was generated;
      // the client must still be told which build it is actually talking to.
      version,
    },
    ...(SNAPSHOT?.instructions ? { instructions: SNAPSHOT.instructions } : {}),
  };
}

function localToolsList(message) {
  if (!SNAPSHOT) {
    replyError(
      message.id,
      -32603,
      'The bundled tool catalogue is missing from this install. Reinstall pinin-mcp, or set PININ_API_KEY to read the tools from the endpoint.',
    );
    return;
  }
  reply(message.id, { tools: SNAPSHOT.tools });
}

/** Relay an upstream answer, or explain that the endpoint is unreachable. */
async function forward(message) {
  inFlight += 1;
  try {
    const { status, text } = await relay(message);
    if (!text) return; // A notification answers 202 with no body.
    // The server answers protocol-shaped errors (401, 405, 413) as JSON-RPC too,
    // so relaying them unchanged is correct; only a non-JSON body needs wrapping.
    try {
      JSON.parse(text);
      out(`${text}\n`);
    } catch {
      replyError(
        message?.id,
        -32603,
        status === 404
          ? 'The Pinin MCP endpoint was not found. Check PININ_MCP_URL.'
          : `The Pinin MCP endpoint answered HTTP ${status}.`,
      );
    }
  } catch (error) {
    const timedOut = error?.name === 'TimeoutError' || error?.name === 'AbortError';
    replyError(
      message?.id,
      -32603,
      timedOut
        ? 'The Pinin MCP endpoint did not answer in time. Try again.'
        : 'Could not reach the Pinin MCP endpoint. Check your network and PININ_MCP_URL.',
    );
  } finally {
    inFlight -= 1;
    maybeExit();
  }
}

/**
 * `tools/list` prefers the endpoint, so a tool added upstream appears without a
 * release, and falls back to the snapshot when there is no key or the call
 * fails. A listing one release behind beats no listing at all.
 */
async function listTools(message) {
  if (!HAS_KEY) return localToolsList(message);

  inFlight += 1;
  try {
    const { text } = await relay(message);
    if (text) {
      const parsed = JSON.parse(text);
      if (parsed?.result?.tools?.length || parsed?.error) {
        out(`${text}\n`);
        return;
      }
    }
  } catch {
    // network, timeout or an unparseable body — the snapshot still answers
  } finally {
    inFlight -= 1;
    maybeExit();
  }
  trace('tools/list fell back to the bundled catalogue');
  localToolsList(message);
}

async function handleMessage(message) {
  if (Array.isArray(message)) {
    for (const item of message) await handleMessage(item);
    return;
  }
  if (!message || typeof message !== 'object') return;

  const method = message.method;
  const isRequest = message.id !== undefined && message.id !== null;

  // Answered here so a client can always complete the handshake and read the
  // tool list, whatever the environment looks like.
  if (method === 'initialize') return reply(isRequest ? message.id : null, localInitialize(message));
  if (method === 'ping' && isRequest) return reply(message.id, {});
  if (method === 'tools/list' && isRequest) return listTools(message);

  if (method === 'tools/call' && !HAS_KEY) {
    if (!isRequest) return;
    return replyError(
      message.id,
      -32001,
      'PININ_API_KEY is required to call a Pinin tool. Create one at https://pinin.ai/developers (Enterprise plan) and set it in the server environment.',
    );
  }

  // A notification has no answer to give; with no key there is nothing upstream
  // needs to hear either.
  if (!HAS_KEY && !isRequest) return;
  return forward(message);
}

function handleLine(rawLine) {
  const line = rawLine.trim();
  if (!line) return;

  let message;
  try {
    message = JSON.parse(line);
  } catch {
    replyError(null, -32700, 'Parse error: not valid JSON.');
    return;
  }

  // A malformed envelope is caught at the endpoint, where the check lives once.
  void handleMessage(message);
}

let buffer = '';

process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => {
  buffer += chunk;

  if (buffer.length > MAX_MESSAGE_BYTES && !buffer.includes('\n')) {
    buffer = '';
    replyError(null, -32600, 'Message too large.');
    return;
  }

  let newline = buffer.indexOf('\n');
  while (newline !== -1) {
    const line = buffer.slice(0, newline);
    buffer = buffer.slice(newline + 1);
    if (line.length > MAX_LINE_BYTES) {
      replyError(null, -32600, 'Message too large.');
    } else {
      handleLine(line);
    }
    newline = buffer.indexOf('\n');
  }
});

process.stdin.on('end', () => {
  if (buffer.trim()) handleLine(buffer);
  buffer = '';
  stdinClosed = true;
  maybeExit();
});

process.stdin.on('error', (error) => {
  process.stderr.write(`pinin-mcp: stdin error: ${error?.message ?? 'unknown'}\n`);
  process.exit(1);
});

// A closed stdout means the client is gone; do not keep the process alive.
process.stdout.on('error', () => process.exit(0));

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => process.exit(0));
}
