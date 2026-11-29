"""Thin HTTP client for the Pinin public API (https://pinin.ai/api/v1).

One place that knows about auth, version pinning, timeouts and the error
envelope, so the MCP tools stay a few lines each.
"""

from __future__ import annotations

import base64
import mimetypes
import os
from pathlib import Path
from typing import Any, Optional

import httpx

DEFAULT_BASE_URL = "https://pinin.ai/api/v1"
DEFAULT_TIMEOUT = 60.0
MAX_INLINE_BYTES = 20 * 1024 * 1024  # the API rejects larger inline payloads


class PininError(RuntimeError):
    """A non-2xx answer from the Pinin API, carrying the wire error code."""

    def __init__(self, status: int, code: str, message: str, request_id: Optional[str] = None):
        self.status = status
        self.code = code
        self.request_id = request_id
        hint = f" (request_id {request_id})" if request_id else ""
        super().__init__(f"{status} {code}: {message}{hint}")


class PininClient:
    def __init__(
        self,
        api_key: Optional[str] = None,
        base_url: Optional[str] = None,
        api_version: Optional[str] = None,
        timeout: float = DEFAULT_TIMEOUT,
    ) -> None:
        self.api_key = api_key or os.environ.get("PININ_API_KEY", "").strip()
        self.base_url = (base_url or os.environ.get("PININ_BASE_URL") or DEFAULT_BASE_URL).rstrip("/")
        self.api_version = api_version or os.environ.get("PININ_API_VERSION")
        self.timeout = timeout

    # ---- plumbing -------------------------------------------------------

    def _headers(self) -> dict[str, str]:
        headers = {"Accept": "application/json", "User-Agent": "pinin-mcp/0.1.0"}
        if self.api_key:
            headers["Authorization"] = "Bearer " + self.api_key
        if self.api_version:
            headers["X-Pinin-Api-Version"] = self.api_version
        return headers

    def _request(
        self,
        method: str,
        path: str,
        *,
        json_body: Optional[dict[str, Any]] = None,
        params: Optional[dict[str, Any]] = None,
        auth: bool = True,
        follow_redirects: bool = False,
    ) -> httpx.Response:
        if auth and not self.api_key:
            raise PininError(
                401,
                "missing_api_key",
                "Set PININ_API_KEY to a key from https://pinin.ai/developers (scopes: "
                "restorations:read, restorations:write).",
            )
        cleaned = {k: v for k, v in (params or {}).items() if v is not None}
        with httpx.Client(timeout=self.timeout, follow_redirects=follow_redirects) as client:
            response = client.request(
                method,
                f"{self.base_url}{path}",
                json=json_body,
                params=cleaned or None,
                headers=self._headers(),
            )
        if response.status_code >= 400:
            raise self._error(response)
        return response

    @staticmethod
    def _error(response: httpx.Response) -> PininError:
        request_id = response.headers.get("x-request-id")
        try:
            payload = response.json()
            err = payload.get("error") or {}
            code = err.get("code") or f"http_{response.status_code}"
            message = err.get("message") or response.text[:400]
        except Exception:  # noqa: BLE001 - never let error parsing mask the error
            code = f"http_{response.status_code}"
            message = response.text[:400] or response.reason_phrase
        return PininError(response.status_code, code, message, request_id)

    def _json(self, method: str, path: str, **kwargs: Any) -> dict[str, Any]:
        return self._request(method, path, **kwargs).json()

    # ---- endpoints ------------------------------------------------------

    def health(self) -> dict[str, Any]:
        return self._json("GET", "/health", auth=False)

    def modes(self) -> dict[str, Any]:
        return self._json("GET", "/modes")

    def account(self) -> dict[str, Any]:
        return self._json("GET", "/account")

    def usage(self, days: Optional[int] = None) -> dict[str, Any]:
        return self._json("GET", "/usage", params={"days": days})

    def create_restoration(self, body: dict[str, Any]) -> dict[str, Any]:
        return self._json("POST", "/restorations", json_body=body)

    def get_restoration(self, restoration_id: str) -> dict[str, Any]:
        return self._json("GET", f"/restorations/{restoration_id}")

    def list_restorations(self, **params: Any) -> dict[str, Any]:
        return self._json("GET", "/restorations", params=params)

    def cancel_restoration(self, restoration_id: str) -> dict[str, Any]:
        return self._json("POST", f"/restorations/{restoration_id}/cancel", json_body={})

    def download_url(self, restoration_id: str, image: str = "restored") -> str:
        response = self._request(
            "GET", f"/restorations/{restoration_id}/download", params={"image": image}
        )
        return str(response.url)

    # ---- helpers --------------------------------------------------------

    @staticmethod
    def encode_local_image(path: str) -> tuple[str, str]:
        """Return (base64, mime_type) for a local file, refusing anything huge."""
        file_path = Path(path).expanduser()
        if not file_path.is_file():
            raise PininError(400, "file_not_found", f"No such file: {file_path}")
        raw = file_path.read_bytes()
        if len(raw) > MAX_INLINE_BYTES:
            raise PininError(
                413,
                "image_too_large",
                f"{file_path.name} is {len(raw) // 1024} KB; upload it somewhere public and pass "
                "image_url instead (inline images are capped at 20 MB).",
            )
        mime = mimetypes.guess_type(file_path.name)[0] or "image/jpeg"
        return base64.b64encode(raw).decode("ascii"), mime
