"""Service-to-service authentication.

Callers send:  X-Service-Id, X-Timestamp (unix seconds), X-Signature = hex(HMAC-SHA256(secret, f"{ts}.{raw_body}")).
Rejects unknown clients, bad signatures and timestamps outside the allowed skew (replay protection).
"""

from __future__ import annotations

import hashlib
import hmac
import time

from fastapi import Depends, HTTPException, Request, status

from .settings import Settings, get_settings


def sign(secret: str, ts: str, body: bytes) -> str:
    return hmac.new(secret.encode(), f"{ts}.".encode() + body, hashlib.sha256).hexdigest()


async def require_service_auth(request: Request, settings: Settings = Depends(get_settings)) -> str:
    client = request.headers.get("x-service-id", "")
    ts = request.headers.get("x-timestamp", "")
    sig = request.headers.get("x-signature", "")
    if client not in settings.allowed_clients:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "unknown service client")
    try:
        ts_int = int(ts)
    except ValueError:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "invalid timestamp") from None
    if abs(time.time() - ts_int) > settings.max_clock_skew_seconds:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "timestamp outside allowed window")
    body = await request.body()
    expected = sign(settings.service_shared_secret, ts, body)
    if not hmac.compare_digest(expected, sig):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "invalid signature")
    return client
