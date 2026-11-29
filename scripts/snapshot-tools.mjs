#!/usr/bin/env node
/**
 * Regenerate `tools.snapshot.json` from the live endpoint.
 *
 * The snapshot is what lets the bridge answer `initialize` and `tools/list`
 * without a credential — which is what lets a directory containerise the server
 * and read its tools, and what keeps a client with a mis-set key from seeing
 * "Connection closed" instead of a readable error.
 *
 * Run it after changing a tool on the endpoint, and commit the result:
 *
 *   PININ_API_KEY=pnn_live_… node scripts/snapshot-tools.mjs
 *
 * A read-only key is enough: `initialize` and `tools/list` spend no credits.
 */

import process from 'node:process';
import { writeFileSync } from 'node:fs';

const ENDPOINT = (process.env.PININ_MCP_URL ?? 'https://pinin.ai/api/mcp').trim();
const KEY = (process.env.PININ_API_KEY ?? '').trim();
const OUT = new URL('../tools.snapshot.json', import.meta.url);

if (!KEY.startsWith('pnn_live_')) {
  process.stderr.write('PININ_API_KEY (pnn_live_…) is required to snapshot the live catalogue.\n');
  process.exit(1);
}

async function rpc(id, method, params = {}) {
  const response = await fetch(ENDPOINT, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${KEY}`,
      'content-type': 'application/json',
      accept: 'application/json',
      'user-agent': 'pinin-mcp-snapshot/1',
    },
    body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
    signal: AbortSignal.timeout(30_000),
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`${method} → HTTP ${response.status}: ${text.slice(0, 200)}`);
  const parsed = JSON.parse(text);
  if (parsed.error) throw new Error(`${method} → ${parsed.error.code} ${parsed.error.message}`);
  return parsed.result;
}

const init = await rpc(1, 'initialize', {
  protocolVersion: '2025-06-18',
  capabilities: {},
  clientInfo: { name: 'snapshot', version: '1' },
});
const list = await rpc(2, 'tools/list');

const snapshot = {
  generatedAt: new Date().toISOString(),
  endpoint: ENDPOINT,
  serverInfo: init.serverInfo,
  instructions: init.instructions ?? null,
  capabilities: init.capabilities ?? { tools: { listChanged: false } },
  tools: list.tools ?? [],
};

writeFileSync(OUT, `${JSON.stringify(snapshot, null, 2)}\n`, 'utf8');
process.stdout.write(`wrote ${snapshot.tools.length} tools from ${ENDPOINT} to tools.snapshot.json\n`);
