"""Pinin MCP server.

Exposes Pinin's photo restoration API as MCP tools so an agent can prepare a
photo, queue a restoration, follow it to completion and hand back the result —
the same pipeline the web app uses, billed the same way.

Run over stdio:

    PININ_API_KEY=... uvx --from git+https://github.com/UmbertoBiz/pinin-mcp pinin-mcp
"""

from __future__ import annotations

import functools
import time
from typing import Any, Callable, Optional

import httpx
from mcp.server.mcpserver import MCPServer
from mcp.server.mcpserver.exceptions import ToolError

from .client import PininClient, PininError

mcp = MCPServer(
    name="pinin",
    instructions=(
        "Pinin restores old and damaged photographs: it repairs dust, scratches, tears and "
        "fading, colorizes black-and-white images, and upscales or deblurs soft scans.\n\n"
        "Typical loop: call list_modes, then restore_photo with either a public image_url or a "
        "local image_path, then wait_for_restoration, then download_restoration. Every job costs "
        "credits from the account behind PININ_API_KEY, so pass dry_run=true first when you are "
        "unsure whether a request is well formed. Results are kept for 30 days."
    ),
)

_client: Optional[PininClient] = None


def expected_errors(fn: Callable[..., Any]) -> Callable[..., Any]:
    """Turn an anticipated API failure into a readable tool error, not a crash."""

    @functools.wraps(fn)
    def wrapper(*args: Any, **kwargs: Any) -> Any:
        try:
            return fn(*args, **kwargs)
        except PininError as exc:
            raise ToolError(str(exc)) from exc

    return wrapper


def client() -> PininClient:
    global _client
    if _client is None:
        _client = PininClient()
    return _client


@mcp.tool()
@expected_errors
def pinin_health() -> dict[str, Any]:
    """Check that the Pinin API and its database are serving requests. No key needed."""
    return client().health()


@mcp.tool()
@expected_errors
def list_modes() -> dict[str, Any]:
    """List the restoration modes (all-in-one, dust-scratch, colorize, deblur-upscale, upscale-only) and their credit cost."""
    return client().modes()


@mcp.tool()
@expected_errors
def restore_photo(
    image_url: Optional[str] = None,
    image_path: Optional[str] = None,
    mode: str = "all-in-one",
    seed: Optional[int] = None,
    metadata: Optional[dict[str, Any]] = None,
    dry_run: bool = False,
) -> dict[str, Any]:
    """Queue one photo for restoration and return the job.

    Give either a public https `image_url` or a local `image_path` (sent inline as base64,
    max 20 MB). `mode` is one of all-in-one, dust-scratch, colorize, deblur-upscale,
    upscale-only. `seed` makes the output reproducible. Pass `dry_run=true` to validate and
    price the request without spending credits.
    """
    if bool(image_url) == bool(image_path):
        raise PininError(
            400, "invalid_request", "Pass exactly one of image_url or image_path."
        )

    body: dict[str, Any] = {"mode": mode}
    if image_url:
        body["image_url"] = image_url
    else:
        assert image_path is not None
        encoded, mime = PininClient.encode_local_image(image_path)
        body["image_base64"] = encoded
        body["mime_type"] = mime
    if seed is not None:
        body["seed"] = seed
    if metadata:
        body["metadata"] = metadata
    if dry_run:
        body["dry_run"] = True

    return client().create_restoration(body)


@mcp.tool()
@expected_errors
def get_restoration(restoration_id: str) -> dict[str, Any]:
    """Fetch one restoration: status, mode, credits, image URLs and share link."""
    return client().get_restoration(restoration_id)


@mcp.tool()
@expected_errors
def wait_for_restoration(
    restoration_id: str, timeout_seconds: int = 180, poll_interval_seconds: int = 5
) -> dict[str, Any]:
    """Poll a restoration until it completes or fails (or the timeout expires).

    Returns the final job object, including a `timed_out` flag when the wait ended
    early so the caller can decide whether to keep polling.
    """
    deadline = time.monotonic() + max(1, timeout_seconds)
    interval = max(1, poll_interval_seconds)
    last: dict[str, Any] = {}
    while True:
        last = client().get_restoration(restoration_id)
        status = last.get("status")
        if status in ("completed", "failed") or "error" in str(last.get("status", "")):
            return last
        if time.monotonic() >= deadline:
            last["timed_out"] = True
            return last
        time.sleep(interval)


@mcp.tool()
@expected_errors
def list_restorations(
    limit: int = 20,
    status: Optional[str] = None,
    mode: Optional[str] = None,
    updated_since: Optional[str] = None,
) -> dict[str, Any]:
    """List recent restorations, newest first. `status` is pending, processing, completed or failed.

    `updated_since` (ISO 8601) is the sweep a polling client runs to reconcile jobs it missed.
    """
    return client().list_restorations(
        limit=limit, status=status, mode=mode, updated_since=updated_since
    )


@mcp.tool()
@expected_errors
def download_restoration(
    restoration_id: str, output_path: Optional[str] = None, image: str = "restored"
) -> dict[str, Any]:
    """Resolve the short-lived signed URL for a finished restoration, optionally saving the file.

    `image` is `restored` (default) or `original`. When `output_path` is given the bytes are
    written there and the path is returned; otherwise only the URL is.
    """
    url = client().download_url(restoration_id, image=image)
    result: dict[str, Any] = {"restoration_id": restoration_id, "image": image, "url": url}
    if output_path:
        with httpx.Client(timeout=120.0, follow_redirects=True) as http:
            response = http.get(url)
            response.raise_for_status()
            with open(output_path, "wb") as handle:
                handle.write(response.content)
        result["saved_to"] = output_path
        result["bytes"] = len(response.content)
    return result


@mcp.tool()
@expected_errors
def cancel_restoration(restoration_id: str) -> dict[str, Any]:
    """Cancel a queued or running restoration. Unspent credits are returned to the account."""
    return client().cancel_restoration(restoration_id)


@mcp.tool()
@expected_errors
def get_account() -> dict[str, Any]:
    """Show the plan, credit balance and limits (batch cap, concurrency, requests per minute)."""
    return client().account()


@mcp.tool()
@expected_errors
def get_usage(days: int = 30) -> dict[str, Any]:
    """Usage analytics: totals, this month's credits, per-key and per-day breakdown."""
    return client().usage(days=days)


def main() -> None:
    mcp.run()


if __name__ == "__main__":
    main()
