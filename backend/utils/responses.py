"""Standardised JSON response builders, pagination, and PII masking helpers."""
from __future__ import annotations

from typing import Any, Dict, List, Tuple


def success_payload(
    data: Any = None,
    message: str = "Operation completed",
    meta: Dict[str, Any] | None = None,
) -> Dict[str, Any]:
    body: Dict[str, Any] = {
        "success": True,
        "data": data if data is not None else {},
        "message": message,
    }
    if meta is not None:
        body["meta"] = meta
    return body


def error_payload(
    message: str,
    code: str = "BAD_REQUEST",
    details: Any = None,
) -> Dict[str, Any]:
    body: Dict[str, Any] = {
        "success": False,
        "error": {
            "code": code,
            "message": message,
        },
        "message": message,
    }
    if details is not None:
        body["error"]["details"] = details
    return body


def parse_pagination(params: Dict[str, List[str]], default_limit: int = 50, max_limit: int = 200) -> Tuple[int, int]:
    raw_page = (params.get("page") or ["1"])[0]
    raw_limit = (params.get("limit") or [str(default_limit)])[0]
    try:
        page = max(1, int(raw_page))
    except ValueError:
        page = 1
    try:
        limit = max(1, min(max_limit, int(raw_limit)))
    except ValueError:
        limit = default_limit
    return page, limit


def mask_email(email: str | None) -> str:
    if not email or "@" not in email:
        return "[REDACTED]"
    local, domain = email.split("@", 1)
    head = local[:2] if len(local) >= 2 else local[:1]
    return f"{head}***@{domain}"


def mask_phone(phone: str | None) -> str:
    if not phone:
        return "[REDACTED]"
    digits = "".join(ch for ch in phone if ch.isdigit())
    if len(digits) < 4:
        return "****"
    return f"******{digits[-4:]}"
