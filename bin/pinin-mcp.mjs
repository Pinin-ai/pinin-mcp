#!/usr/bin/env node
/**
 * `pinin-mcp` — the local half of Pinin's MCP server.
 *
 * It is a bridge, not a second server. Claude Desktop, Claude Code, Cursor and
 * VS Code launch a local process and speak JSON-RPC on stdin/stdout; the tools,
 * the schemas and every decision live at `https://pinin.ai/api/mcp`, so there is
 * exactly one place to change a tool and no way for the two to disagree.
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
 *   PININ_API_KEY   required — a `pnn_live_…` key from https://pinin.ai/developers
 *   PININ_MCP_URL   optional — defaults to https://pinin.ai/api/mcp
 *   PININ_MCP_DEBUG optional — "1" for protocol traces on stderr (no key, ever)
 */

import process from 'node:process';

const DEFAULT_URL = 'https://pinin.ai/api/mcp';
const MAX_LINE_BYTES = 1024 * 1024;
const MAX_MESSAGE_BYTES = 1024 * 1024;
const REQUEST_TIMEOUT_MS = 60_000;

const version = '1.0.0';
const debug = process.env.PININ_MCP_DEBUG === '1';

/** Write, and exit only once the write has flushed. */
const flushExit = (code, text) => process.stdout.write(text, () => process.exit(code));

function trace(...parts) {
  if (!debug) return;
  process.stderr.write(`[pinin-mcp] ${parts.join(' ')}\n`);
}

function fatal(message) {
  process.stderr.write(`pinin-mcp: ${message}\n`);
  process.exit(1);
}

const API_KEY = (process.env.PININ_API_KEY ?? '').trim();
const ENDPOINT = (process.env.PININ_MCP_URL ?? DEFAULT_URL).trim();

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
      '  PININ_API_KEY    required. A pnn_live_… key (Enterprise plan).',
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

if (!API_KEY) {
  fatal('PININ_API_KEY is not set. Create a key at https://pinin.ai/developers and export it.');
}
if (!API_KEY.startsWith('pnn_live_')) {
  fatal('PININ_API_KEY does not look like a Pinin key (they start with pnn_live_).');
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


async function forward(message) {
  inFlight += 1;
  try {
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

    if (!text) {
      // A notification answers 202 with no body: nothing to relay.
      return;
    }

    // The server answers protocol-shaped errors (401, 405, 413) as JSON-RPC too,
    // so relaying them unchanged is correct; only a non-JSON body needs wrapping.
    try {
      JSON.parse(text);
      out(`${text}\n`);
      return;
    } catch {
      out(
        `${JSON.stringify({
          jsonrpc: '2.0',
          id: message?.id ?? null,
          error: {
            code: -32603,
            message:
              response.status === 404
                ? 'The Pinin MCP endpoint was not found. Check PININ_MCP_URL.'
                : `The Pinin MCP endpoint answered HTTP ${response.status}.`,
          },
        })}\n`,
      );
    }
  } catch (error) {
    const timedOut = error?.name === 'TimeoutError' || error?.name === 'AbortError';
    out(
      `${JSON.stringify({
        jsonrpc: '2.0',
        id: message?.id ?? null,
        error: {
          code: -32603,
          message: timedOut
            ? 'The Pinin MCP endpoint did not answer in time. Try again.'
            : 'Could not reach the Pinin MCP endpoint. Check your network and PININ_MCP_URL.',
        },
      })}\n`,
    );
  } finally {
    inFlight -= 1;
    maybeExit();
  }
}

function handleLine(rawLine) {
  const line = rawLine.trim();
  if (!line) return;

  let message;
  try {
    message = JSON.parse(line);
  } catch {
    out(
      `${JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error: not valid JSON.' } })}\n`,
    );
    return;
  }

  // A malformed envelope is caught at the endpoint, where the check lives once.
  void forward(message);
}

let buffer = '';

process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => {
  buffer += chunk;

  if (buffer.length > MAX_MESSAGE_BYTES && !buffer.includes('\n')) {
    buffer = '';
    out(
      `${JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Message too large.' } })}\n`,
    );
    return;
  }

  let newline = buffer.indexOf('\n');
  while (newline !== -1) {
    const line = buffer.slice(0, newline);
    buffer = buffer.slice(newline + 1);
    if (line.length > MAX_LINE_BYTES) {
      out(
        `${JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Message too large.' } })}\n`,
      );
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
