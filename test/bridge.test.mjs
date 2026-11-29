/**
 * End-to-end test for the `pinin-mcp` stdio bridge.
 *
 * The bridge is spawned as a real child process — that is the only way to prove
 * the thing that matters about a stdio transport: that stdout carries JSON-RPC
 * and nothing else, and that the API key never appears in it.
 *
 * The endpoint is a local HTTP server that answers like `pinin.ai/api/mcp` does.
 *
 * Run: node test/bridge.test.mjs
 */

import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const BIN = join(here, '..', 'bin', 'pinin-mcp.mjs');
const KEY = 'pnn_live_feedfacefeedfacefeedfacefeedface';

let failures = 0;
let checks = 0;
const check = (name, condition, detail) => {
  checks += 1;
  if (condition) return console.log(`  ok   ${name}`);
  failures += 1;
  console.log(`  FAIL ${name}${detail === undefined ? '' : ` — ${JSON.stringify(detail)}`}`);
};

let lastAuth = null;
const server = createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    lastAuth = req.headers.authorization ?? null;
    let message;
    try {
      message = JSON.parse(body);
    } catch {
      res.writeHead(400).end();
      return;
    }

    if (!req.headers.authorization?.startsWith('Bearer pnn_live_')) {
      res.writeHead(401, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32001, message: 'missing_api_key' } }));
      return;
    }

    const send = (payload) => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(payload));
    };

    if (message.method === 'notifications/initialized') {
      res.writeHead(202);
      res.end();
      return;
    }
    if (message.method === 'initialize') {
      return send({
        jsonrpc: '2.0',
        id: message.id,
        result: { protocolVersion: '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'pinin', version: '1.0.0' } },
      });
    }
    if (message.method === 'tools/list') {
      return send({ jsonrpc: '2.0', id: message.id, result: { tools: [{ name: 'pinin_restore_photo' }] } });
    }
    return send({ jsonrpc: '2.0', id: message.id, error: { code: -32601, message: 'Method not found.' } });
  });
});

/** Drive one child process with a list of lines; collect stdout lines. */
function runChild(lines, env = {}) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [BIN], {
      env: { ...process.env, PININ_MCP_URL: `http://127.0.0.1:${server.address().port}`, ...env },
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8').on('data', (c) => (stdout += c));
    child.stderr.setEncoding('utf8').on('data', (c) => (stderr += c));

    for (const line of lines) child.stdin.write(`${line}\n`);
    child.stdin.end();

    const timer = setTimeout(() => child.kill('SIGKILL'), 15_000);
    child.on('close', (code) => {
      clearTimeout(timer);
      const out = stdout.split('\n').filter((line) => line.trim() !== '');
      resolve({ code, out, parsed: out.map((line) => JSON.parse(line)), stderr, stdout });
    });
  });
}

async function main() {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${server.address().port}`;

  console.log('\nHappy path');
  {
    const result = await runChild(
      [
        JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } }),
        JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }),
        JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }),
      ],
      { PININ_API_KEY: KEY, PININ_MCP_URL: url },
    );

    check('child exits cleanly', result.code === 0, result.code);
    check('one stdout line per request, none for the notification', result.out.length === 2, result.out.length);
    check('initialize answered', result.parsed[0]?.result?.serverInfo?.name === 'pinin', result.parsed[0]);
    check('tools/list answered', result.parsed[1]?.result?.tools?.[0]?.name === 'pinin_restore_photo');
    check('key forwarded upstream', lastAuth === `Bearer ${KEY}`, lastAuth);
    check('key never appears on stdout', !result.stdout.includes(KEY.slice(9)));
    check('stdout is pure JSON (every line parses)', result.parsed.length === result.out.length);
  }

  console.log('\nRefusals and malformed input');
  {
    // The process starts and serves the catalogue with no credential: a
    // directory that containerises this repo has to be able to read the tools,
    // and a client with a mis-set key has to see why instead of "Connection closed".
    lastAuth = null;
    const noKey = await runChild(
      [
        JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } }),
        JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }),
        JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'pinin_list_modes', arguments: {} } }),
      ],
      { PININ_API_KEY: '', PININ_MCP_URL: url },
    );
    check('missing key → starts and exits cleanly', noKey.code === 0, noKey.code);
    check('missing key → explains itself on stderr', noKey.stderr.includes('PININ_API_KEY'), noKey.stderr.slice(0, 120));
    check('missing key → initialize still answers', noKey.parsed[0]?.result?.serverInfo?.name === 'pinin', noKey.parsed[0]);
    check('missing key → tools/list served from the snapshot', noKey.parsed[1]?.result?.tools?.length === 8, noKey.parsed[1]?.result?.tools?.length);
    check('missing key → tools/call is a readable error', noKey.parsed[2]?.error?.code === -32001, noKey.parsed[2]);
    check('missing key → nothing was sent upstream', lastAuth === null, lastAuth);

    const wrongShape = await runChild(
      [
        JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize' }),
        JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'pinin_get_account', arguments: {} } }),
      ],
      { PININ_API_KEY: 'sk_whatever', PININ_MCP_URL: url },
    );
    check('non-Pinin key → starts and exits cleanly', wrongShape.code === 0, wrongShape.code);
    check('non-Pinin key → names the expected prefix', wrongShape.stderr.includes('pnn_live_'), wrongShape.stderr.slice(0, 160));
    check('non-Pinin key → call refused with -32001', wrongShape.parsed[1]?.error?.code === -32001, wrongShape.parsed[1]);

    const garbage = await runChild(['{"jsonrpc":', '{"jsonrpc":"2.0","id":3,"method":"resources/list"}'], {
      PININ_API_KEY: KEY,
      PININ_MCP_URL: url,
    });
    check('parse error answered with -32700', garbage.parsed[0]?.error?.code === -32700, garbage.parsed[0]);
    check('the following good line still runs', garbage.parsed[1]?.error?.code === -32601, garbage.parsed[1]);
  }

  console.log('\nUnreachable endpoint');
  {
    const result = await runChild(
      [
        JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize' }),
        JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }),
        JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'pinin_list_modes', arguments: {} } }),
      ],
      { PININ_API_KEY: KEY, PININ_MCP_URL: 'http://127.0.0.1:1' },
    );
    check('unreachable → initialize still answers', result.parsed[0]?.result?.serverInfo?.name === 'pinin', result.parsed[0]);
    check('unreachable → tools/list falls back to the snapshot', result.parsed[1]?.result?.tools?.length === 8, result.parsed[1]?.result?.tools?.length);
    check('unreachable → a call is a JSON-RPC error, not a crash', result.parsed[2]?.error?.code === -32603, result.parsed[2]);
    check('unreachable → no key in the message', !result.stdout.includes(KEY.slice(9)));
    check('unreachable → still exits cleanly', result.code === 0, result.code);
  }

  server.close();
  console.log(`\n${checks - failures}/${checks} checks passed\n`);
  if (failures) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error);
  server.close();
  process.exitCode = 1;
});
