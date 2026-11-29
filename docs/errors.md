# Errors

Every code below is produced by `api-v1` and passed through untouched. `code` is the stable identifier; `message` is written for a person and may be reworded without notice. Branch on `code`.

A refused call arrives as a tool result with `isError: true` and a JSON body:

```json
{
  "http_status": 402,
  "code": "insufficient_credits",
  "message": "This account has no credits left. Top up to restore more photographs.",
  "request_id": "req_01J8ZP…"
}
```

Quote `request_id` when reporting a problem; it is the one thing support cannot reconstruct from a description.

## Authentication — `401`

| Code | Meaning | What to do |
|---|---|---|
| `missing_api_key` | No credential reached the endpoint. | Set `PININ_API_KEY`, or send `Authorization: Bearer …` / `X-API-Key: …`. |
| `invalid_api_key` | The key does not exist. Revoked, mistyped, or from another project. | Mint a new key. |
| `revoked_api_key` | The key existed and was revoked. | Mint a new key. Revocation applies from the next request. |
| `expired_api_key` | The key passed its `expires_at`. | Mint a new one; this one is not renewable. |

A value that cannot be a Pinin key at all is refused before any upstream call, with `-32001` and a sentence naming the `pnn_live_` prefix. That is deliberate: a typo costs nothing, not a request.

## Authorisation — `403`

| Code | Meaning | What to do |
|---|---|---|
| `api_requires_enterprise` | The account is not on Enterprise. | Upgrade, or use the dashboard. |
| `subscription_inactive` | The plan lapsed, or the payment failed. | Check the subscription status. |
| `insufficient_scope` | The key is valid but lacks the scope this route needs. | Add the scope when minting a key; scopes cannot be edited afterwards. |

## Credits — `402`

| Code | Meaning | What to do |
|---|---|---|
| `insufficient_credits` | The balance is zero or below the cost of the request. | Top up. `pinin_get_account` and `pinin_get_usage` stay readable. |
| `monthly_key_cap_reached` | This key hit its own `monthly_credit_cap`. | Use another key, or raise the cap on this one. |

Credits are charged when a job settles, never when it is queued — so a failed restoration costs nothing, and an empty balance cannot be reached by a job that then fails.

## Rate limits — `429`

| Code | Meaning | What to do |
|---|---|---|
| `rate_limit_exceeded` | The key's requests-per-minute ceiling. | Wait `retry-after` seconds. |
| `account_rate_limit_exceeded` | The account's ceiling across all keys. | Wait `retry-after`. |
| `batch_limit_reached` | Too many concurrent jobs. | Wait for the queue to drain, then re-submit. |

## Conflicts — `409`

| Code | Meaning | What to do |
|---|---|---|
| `idempotency_in_progress` | A call with this `Idempotency-Key` is still creating its jobs. | Wait `retry-after`; do not resend. |
| `too_late_to_cancel` | The job left the queue and is being restored. | Let it finish — the credit is already spent and the result is worth having. |
| `already_completed` / `already_failed` | The job is finished. | Read it with `pinin_get_restoration`. |
| `not_ready` | The restored file does not exist yet. | Poll, or wait for the webhook. |
| `key_limit_reached` | Ten active keys is the ceiling. | Revoke one before minting another. |
| `webhook_limit_reached` | The account's endpoint ceiling. | Remove one. |

## Request problems — `400` / `413` / `415` / `422`

| Code | Meaning |
|---|---|
| `no_images` | Nothing to restore: none of `image_url`, `images`, `image_base64` was supplied. |
| `too_many_images` | Over the per-request cap. |
| `invalid_url` | The URL is not `https`, or not a URL. |
| `invalid_mode` | Not one of the five modes — `pinin_list_modes` has the list. |
| `invalid_metadata` | Over 2 KB, or not a JSON object. |
| `invalid_seed` | Not an integer. |
| `invalid_idempotency_key` | Shorter than 8 characters. |
| `idempotency_key_reused` (`422`) | The key was used before with a different body. Use a new key. |
| `payload_too_large` / `file_too_large` (`413`) | The request or the image is too big. Send a URL instead. |
| `unsupported_media_type` (`415`) | Not an image Pinin accepts. |
| `unsupported_version` | `X-Pinin-Api-Version` names a version this endpoint does not serve. |
| `invalid_json` | The body is not JSON. |

## Gone — `410`

| Code | Meaning | What to do |
|---|---|---|
| `restoration_expired` | The 30-day retention window closed and the files are deleted. | Submit the photograph again. |

`expires_at` on every job is the exact moment, so a client can warn before this happens.

## The service's own failures — `5xx`

| Code | Meaning |
|---|---|
| `internal_error` | A bug or an unexpected database error. |
| `fetch_failed` (`502`) | Pinin could not fetch the image at `image_url`. An unreachable host, a 404, a redirect to a login page, a `data:` URI. |
| `upload_failed` / `queue_failed` (`502`) | Storage or queue. Retry once, then report it. |
| `image_timeout` (`504`) | The image was too slow to fetch. |
| `service_unavailable` (`503`) | Deliberate shed, during a deploy or an incident. `retry-after` is honest. |
| `rate_limiter_unavailable` (`503`) | Fail-closed: the limiter could not decide, so nothing ran. |

A `5xx` never charged a credit. Retrying once with the same `Idempotency-Key` is safe.

## Protocol errors

These come from the MCP transport itself, not the API:

| Code | Meaning |
|---|---|
| `-32700` | The body was not JSON. |
| `-32600` | Not a JSON-RPC 2.0 request. |
| `-32601` | Unknown method. |
| `-32602` | Unknown tool, or arguments that are not an object. |
| `-32001` | Missing or malformed key — refused at the edge, before any upstream call. |
| `-32603` | Internal error while relaying. |

They are JSON-RPC `error` objects, so a client that only checks `result.isError` will miss them. Both paths matter.

## Debugging a refusal

1. `pinin_get_account` — plan tier, status, credits, and the calling key's own ceiling. Most refusals are visible here.
2. `pinin_get_usage` — did a key hit its cap, or is the account at its rate limit?
3. `PININ_MCP_DEBUG=1` — the bridge narrates each upstream call on stderr, with status and timing, never the key.
