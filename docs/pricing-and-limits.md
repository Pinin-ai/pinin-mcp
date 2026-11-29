# Pricing, credits and limits

The MCP server is not a separate product. It is one more door into the same API, and it is billed, gated and rate-limited by exactly the same code.

## What it costs

| | |
|---|---|
| Plan | **Enterprise** — $299/month, or $249/month billed annually |
| Included | 1,500 credits per month |
| A restoration | **1 credit**, in every mode |
| `dry_run` | free |
| Failed job | refunded automatically |
| Cancelled before it starts | nothing was charged |

A plan is measured in credits, not photographs, because one photograph is one credit regardless of mode. Colorizing a batch of forty costs forty.

You need an Enterprise plan for two separate reasons, and both are enforced:

1. **A key cannot be minted on another tier** — the *Create key* button belongs to Enterprise, and the endpoint behind it refuses anything else.
2. **A request cannot be served without an active subscription** — a key that outlives a lapsed plan answers `403 subscription_inactive`.

The second check is the one that matters operationally: a key is not a bearer of entitlement, only of identity.

## Where credits go

A credit is taken when a job **settles**, not when it is queued. That ordering is deliberate:

- A queued job that fails costs nothing.
- An empty balance can never be reached by a job that then fails.
- `dry_run` answers with the price and the balance after it, without moving either.

If a key has its own `monthly_credit_cap`, a request that would cross it is refused with `402 monthly_key_cap_reached` **before** the job is created. The cap is a spending limit for an agent, and it is the cheapest safety net available: a runaway loop hits the cap instead of the account balance.

## Limits

| Limit | Enterprise | Enforced at |
|---|---|---|
| Images per request | 100 | request validation |
| Batch cap (images per submission, across requests) | 500 | account |
| Concurrent jobs | 24 | queue admission |
| Requests per minute, per key | 300 | key |
| Requests per minute, per account | 600 | account |
| Active keys | 10 | key creation |
| Credit cost per image | 1 | pricing |
| Retention | 30 days | storage |

A request over the per-request cap is refused wholesale (`400 too_many_images`). A batch that hits the concurrency ceiling is **partially** accepted: the images that fit are queued, the rest come back under `failures` with `cap_reached: true` so a client can resubmit exactly those.

Rate limits are per minute and refill continuously. `retry-after` is present on `429` and on a `409 idempotency_in_progress`, and it is honest — honouring it is faster than retrying early.

## Retention

Every restoration stores two files: the original and the result. Both are deleted 30 days after submission.

- `expires_at` on the job is the exact moment, in ISO 8601.
- After it, `pinin_get_restoration` answers `410 restoration_expired` with the deletion date rather than a 404, so a client can say what happened.
- Signed image URLs expire an hour after they are issued. Re-request one; nothing is charged.

If a photograph matters, copy it out of the signed URL. This is not an archive.

## What is not billed

`pinin_get_restoration`, `pinin_list_restorations`, `pinin_download_restoration`, `pinin_cancel_restoration`, `pinin_get_account`, `pinin_get_usage` and `pinin_list_modes` are free, and stay readable when the balance is empty or the subscription lapsed. Diagnostics should never be behind the paywall that caused the problem.

## Checking the numbers

```text
pinin_get_account  → plan.tier, plan.status, plan.credits,
                     limits.batch_cap, limits.concurrency,
                     limits.requests_per_minute,
                     limits.monthly_credit_cap, limits.monthly_credit_spend
pinin_get_usage    → totals over the window, the month by key, and a daily series
```

`monthly_credit_spend` against `monthly_credit_cap` is the number to watch on an agent's key: when they meet, that key is done for the month and the rest of the account is untouched.
