#!/usr/bin/env node
/**
 * A complete Pinin client in one file, with no dependencies and no MCP library.
 *
 * The MCP endpoint is plain JSON-RPC 2.0 over HTTPS. This walks it the way a
 * framework would: initialize, tools/list, then a tool call — and shows the two
 * details that trip people up (tool failures arrive inside `result.content`
 * with `isError: true`, not as JSON-RPC errors), plus polling and the signed
 * download.
 *
 *   PININ_API_KEY=pnn_live_… node examples/node-quickstart.mjs
 *   PININ_API_KEY=pnn_live_… node examples/node-quickstart.mjs <image-url> --restore
 *
 * Without --restore it only prices the request: no credit is spent.
 */

const ENDPOINT = process.env.PININ_MCP_URL ?? 'https://pinin.ai/api/mcp';
const KEY = process.env.PININ_API_KEY;
const IMAGE = process.argv[2]?.startsWith('http')
  ? process.argv[2]
  : 'https://pinin.ai/media/how-to/before.jpg';
const SHOULD_RESTORE = process.argv.includes('--restore');

if (!KEY) {
  console.error('Set PININ_API_KEY to an Enterprise key from https://pinin.ai/developers');
  process.exit(1);
}

let nextId = 1;

async function rpc(method, params) {
  const res = await fetch(ENDPOINT, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      authorization: `Bearer ${KEY}`,
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: nextId++, method, ...(params ? { params } : {}) }),
    signal: AbortSignal.timeout(60_000),
  });

  const text = await res.text();
  if (!text) return { status: res.status, headers: res.headers, body: null };

  const body = JSON.parse(text);
  if (body.error) {
    // A protocol-level failure: the request never reached the API.
    throw new Error(`${method} failed (${body.error.code}): ${body.error.message}`);
  }
  return { status: res.status, headers: res.headers, body };
}

/** Call a tool and hand back the parsed payload, or throw the API's own refusal. */
async function tool(name, args = {}) {
  const { body } = await rpc('tools/call', { name, arguments: args });
  const result = body?.result;
  const text = result?.content?.find((c) => c.type === 'text')?.text ?? '';
  let payload;
  try {
    payload = JSON.parse(text);
  } catch {
    payload = text;
  }
  if (result?.isError) {
    // The bridge forwards the API's error body verbatim: { http_status, code, message, request_id }
    throw new Error(`${name}: ${payload.code ?? 'error'} (${payload.http_status ?? '?'}) — ${payload.message ?? text}`);
  }
  return payload;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------- the session

const init = await rpc('initialize', {
  protocolVersion: '2025-06-18',
  capabilities: {},
  clientInfo: { name: 'pinin-quickstart', version: '1.0.0' },
});
console.log(`server   ${init.body.result.serverInfo.name} ${init.body.result.serverInfo.version}`);
console.log(`protocol ${init.body.result.protocolVersion}`);

const list = await rpc('tools/list');
console.log(`tools    ${list.body.result.tools.map((t) => t.name).join(', ')}\n`);

const account = await tool('pinin_get_account');
console.log(`plan     ${account.plan.tier} (${account.plan.status}) · ${account.plan.credits} credits`);
console.log(`limits   ${account.limits.batch_cap}/batch · ${account.limits.concurrency} concurrent · ${account.limits.requests_per_minute} rpm\n`);

// ---------------------------------------------------------------- price first

const price = await tool('pinin_restore_photo', { image_url: IMAGE, mode: 'all-in-one', dry_run: true });
console.log(`price    1 image, ${price.mode} → ${price.credits_required} credit; balance after ${price.credits_balance - price.credits_required}`);

if (!SHOULD_RESTORE) {
  console.log('\nDry run only. Add --restore to spend a credit and do it for real.');
  process.exit(0);
}

// ---------------------------------------------------------------- for real

const job = await tool('pinin_restore_photo', {
  image_url: IMAGE,
  mode: 'all-in-one',
  metadata: { source: 'node-quickstart' },
  // A retried submit with the same key returns this job instead of charging again.
  idempotency_key: `quickstart-${Date.now()}`,
});
console.log(`\nqueued   ${job.id} · ${job.status} · ${job.order_number}`);

let state = job;
const started = Date.now();
while (Date.now() - started < 240_000 && !['completed', 'failed'].includes(state.status)) {
  const wait = Math.min(Math.max(Number(state.retry_after ?? 3), 2), 15);
  await sleep(wait * 1000);
  state = await tool('pinin_get_restoration', { id: job.id });
  console.log(`         ${state.status}… ${Math.round((Date.now() - started) / 1000)}s`);
}

if (state.status !== 'completed') {
  console.error(`\nRestoration did not complete: ${state.status} ${state.error ?? ''}`);
  process.exit(1);
}

const download = await tool('pinin_download_restoration', { id: job.id });
console.log(`\nrestored ${state.images.restored.url}`);
console.log(`original ${state.images.original.url}`);
console.log(`expires  ${download.expires_at} (the URLs themselves last an hour)`);
console.log(`job data ${state.expires_at}`);
