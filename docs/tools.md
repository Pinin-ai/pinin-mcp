# Tools

Eight tools. Every one is a thin call to `https://pinin.ai/api/v1`, which owns the pricing, the limits and the ids. Nothing is simulated here: what a tool returns is what the API returned.

Contents: [`pinin_restore_photo`](#pinin_restore_photo) · [`pinin_get_restoration`](#pinin_get_restoration) · [`pinin_list_restorations`](#pinin_list_restorations) · [`pinin_download_restoration`](#pinin_download_restoration) · [`pinin_cancel_restoration`](#pinin_cancel_restoration) · [`pinin_get_account`](#pinin_get_account) · [`pinin_get_usage`](#pinin_get_usage) · [`pinin_list_modes`](#pinin_list_modes) · [Error shapes](#error-shapes)

---

## `pinin_restore_photo`

Queue one photograph, or a batch, for restoration. Returns immediately with a job in `pending`; restoration itself happens out of band. Each image costs one credit, charged when the job settles and refunded automatically if it fails.

| Argument | Type | Notes |
|---|---|---|
| `image_url` | string | Public `https` URL. The preferred input. |
| `images` | array | Batch: up to 100 entries, each an `https` URL or an object with `image_url`. |
| `image_base64` | string | Inline image as base64 or a data URL. Single image only; prefer a URL over a few MB. |
| `mime_type` | string | Content type for `image_base64`, for example `image/jpeg`. |
| `mode` | string | `all-in-one` (default), `dust-scratch`, `colorize`, `deblur-upscale`, `upscale-only`. |
| `seed` | integer | Deterministic output: same seed and image, same result. |
| `metadata` | object | Your own JSON, max 2 KB. Returned on the job and echoed in webhook payloads. |
| `idempotency_key` | string | 1–128 printable ASCII characters. A repeat with the same key returns the jobs the first call created instead of charging again. |
| `dry_run` | boolean | Validate and price the request without spending credits. |

One of `image_url`, `images` or `image_base64` is required; `image_url` and `images` are the only pair that makes sense together, and `images` wins.

```json
{
  "object": "restoration",
  "id": "887b66ff-0e2e-4a95-9a0f-0f2f7c0a9d21",
  "status": "pending",
  "mode": "all-in-one",
  "order_number": "API-20261129-C14457CC61",
  "credits": 1,
  "seed": null,
  "metadata": { "origin": "my-app" },
  "expires_at": "2026-12-29T20:43:53.523+00:00",
  "created_at": "2026-11-29T20:43:53.559073+00:00",
  "updated_at": "2026-11-29T20:43:53.559073+00:00",
  "completed_at": null,
  "error": null,
  "images": null,
  "share_url": null
}
```

`dry_run` answers with the price instead of a job (no credit is spent, nothing is queued):

```json
{ "object": "dry_run", "mode": "all-in-one", "images": 2, "credits_required": 2, "credits_balance": 1499, "monthly_spend": 1, "monthly_credit_cap": 50, "batch_cap": 500, "concurrency": 24, "metadata_keys": 1, "valid": true }
```

A single job is answered with `202` and a `retry-after` of 2 seconds. A batch is answered with `202` and:

```json
{
  "object": "list",
  "data": [ … ],
  "failures": [ { "index": 4, "error": "That URL did not return an image.", "code": "invalid_request_error", "status": 400 } ],
  "batch": { "requested": 5, "accepted": 4, "rejected": 1, "cap_reached": false }
}
```

A batch is not all-or-nothing: the images that were accepted are queued and charged, the ones that were not are listed under `failures` with the reason and their index. `cap_reached: true` means the account's concurrency ceiling stopped the tail of the batch; those are rejected rather than queued, so re-submit them once the queue drains.

**Idempotency.** The `Idempotency-Key` travels to the API as a header, so a retried request — a dropped connection, an agent that calls twice — returns the original job rather than charging twice. The key must be at least 8 characters (`400 invalid_idempotency_key` otherwise). Reusing it with a different body is refused with `422 idempotency_key_reused`, and a duplicate that arrives while the first call is still creating its jobs answers `409 idempotency_in_progress` rather than creating a second batch. A replay is marked with the response header `idempotent-replay: true`, which is the cheapest way for an agent to tell it was not charged again.

---

## `pinin_get_restoration`

Read one job. Poll no faster than the `retry_after` value; or register a webhook and stop polling entirely.

| Argument | Type | Notes |
|---|---|---|
| `id` | string | Required. The id `pinin_restore_photo` returned. |

The response is the job object above, with `images` filled in once the job completes:

```json
{
  "object": "restoration",
  "id": "887b66ff-…",
  "status": "completed",
  "mode": "all-in-one",
  "credits": 1,
  "expires_at": "2026-12-29T20:43:53.523+00:00",
  "completed_at": "2026-11-29T20:44:01.578757+00:00",
  "images": {
    "original": { "url": "https://images.pinin.ai/…?exp=…&sig=…", "expires_in": 3600 },
    "restored": { "url": "https://images.pinin.ai/…?exp=…&sig=…", "expires_in": 3600 }
  },
  "error": null
}
```

While the job is `pending` or `processing` the response carries `retry_after` (seconds). A `failed` job carries `error` with a machine code and a sentence, and its credit is already back on the balance.

---

## `pinin_list_restorations`

Newest first, cursor paginated.

| Argument | Type | Notes |
|---|---|---|
| `limit` | integer | 1–100, default 20. |
| `status` | string | `pending`, `processing`, `completed`, `failed`. |
| `mode` | string | One of the five modes. |
| `created_before` | string | ISO 8601 cursor from the previous page's `next_cursor`. |
| `created_before_id` | string | Tiebreaker from `next_cursor_id`. |
| `updated_since` | string | ISO 8601 instant; only jobs touched at or after it. |

`updated_since` is the sweep a long-running agent should run instead of tracking ids: one call returns everything that changed, including jobs finished while it was asleep.

```json
{ "object": "list", "data": [ … ], "has_more": true, "next_cursor": "2026-11-29T20:43:53.559073+00:00", "next_cursor_id": "887b66ff-…" }
```

---

## `pinin_download_restoration`

The signed URL for a finished photograph, valid for at least an hour. Pass `image: "original"` for the source file. Nothing is returned while the job is running.

| Argument | Type | Notes |
|---|---|---|
| `id` | string | Required. |
| `image` | string | `restored` (default) or `original`. |

```json
{
  "object": "download",
  "url": "https://images.pinin.ai/8e63…/restored_….png?exp=1795986000&sig=…",
  "image": "restored",
  "expires_at": "2026-11-29T21:00:00.000Z",
  "http_status": 302
}
```

The endpoint answers `302` with the URL in `Location`; the bridge reports that as a result with `http_status: 302` and an `expires_at` read from the URL's own `exp` parameter. Fetch the URL as-is — the signature covers the path, so adding query parameters breaks it.

---

## `pinin_cancel_restoration`

Cancel a job that has not started. A queued job has not been charged, so cancelling costs nothing. Once the pipeline has picked it up the answer is `too_late_to_cancel` and the credit stands.

| Argument | Type | Notes |
|---|---|---|
| `id` | string | Required. |

---

## `pinin_get_account`

Plan tier and status, credit balance, batch cap, concurrency and the calling key's ceiling. Read it before a batch. It stays readable on an empty balance, so a blocked account can see why it is blocked.

```json
{
  "object": "account",
  "email": "you@example.com",
  "plan": { "tier": "enterprise", "status": "active", "credits": 1496, "renews_at": "2026-12-26T20:07:08.043Z" },
  "limits": {
    "batch_cap": 500,
    "concurrency": 24,
    "requests_per_minute": 300,
    "monthly_credit_cap": 50,
    "monthly_credit_spend": 4
  },
  "keys_active": 1
}
```

No arguments.

---

## `pinin_get_usage`

Requests, errors, restorations and credits per day over the window, the current month by key, and the remaining balance.

| Argument | Type | Notes |
|---|---|---|
| `days` | integer | 1–90, default 30. |

```json
{
  "object": "usage",
  "period_days": 7,
  "totals": { "requests": 93, "errors": 16, "restorations": 8, "credits": 8 },
  "monthly": { "period": "2026-11", "credits_used": 8, "restorations": 8, "credits_balance": 1496 },
  "by_key": [ { "id": "…", "name": "agent", "key_prefix": "pnn_live_1cc7658…", "credits_this_month": 4, "restorations_this_month": 4 } ],
  "daily": [ { "day": "2026-11-26", "requests": 0, "error_requests": 0, "restorations": 4, "credits": 4 } ]
}
```

---

## `pinin_list_modes`

The modes this account can request, with the credit cost of each. No arguments.

```json
{
  "object": "list",
  "data": [
    { "object": "mode", "id": "all-in-one", "name": "Full restoration", "description": "Repairs damage, scratches, fading and blur, then returns a clean high-resolution image.", "credits": 1 },
    { "object": "mode", "id": "dust-scratch", "name": "Dust and scratch removal", "description": "Removes dust, speckling and scratches without altering tone or grain.", "credits": 1 },
    { "object": "mode", "id": "colorize", "name": "Colorization", "description": "Adds natural colour to black-and-white photographs.", "credits": 1 },
    { "object": "mode", "id": "deblur-upscale", "name": "Deblur and upscale", "description": "Recovers soft focus and detail, then enlarges the image.", "credits": 1 },
    { "object": "mode", "id": "upscale-only", "name": "Upscale", "description": "Enlarges the image with detail-preserving upscaling and no restoration pass.", "credits": 1 }
  ]
}
```

---

## Error shapes

Two different things can go wrong, and they arrive differently on purpose.

**A refused request** — bad key, wrong plan, no credits — comes back as a tool result with `isError: true`, carrying the API's own JSON:

```json
{
  "http_status": 402,
  "code": "insufficient_credits",
  "message": "This account has no credits left. Top up to restore more photographs.",
  "request_id": "req_01J8…"
}
```

Read `code`. It is stable; `message` is for a human.

**A broken call** — an unknown tool name, arguments that are not an object — is a JSON-RPC error, `-32602`, because the request never reached the API.

The bridge does not translate either one. If the message reads strangely for an agent, it reads that way because the API wrote it for the caller, and the fix belongs upstream.
