"""Canonical serialisation and SHA-256 hashing utilities."""
from __future__ import annotations

import hashlib
import json
from typing import Any

GENESIS_HASH = "0" * 64


def canonical_json(obj: Any) -> str:
    """Return deterministic, compact UTF-8 JSON representation."""
    return json.dumps(obj, sort_keys=True, separators=(",", ":"), ensure_ascii=False, default=str)


def sha256_hex(data: str | bytes) -> str:
    raw = data.encode("utf-8") if isinstance(data, str) else data
    return hashlib.sha256(raw).hexdigest()


def compute_audit_hash(
    *,
    event_id: str,
    event_type: str,
    actor: str,
    timestamp: str,
    payload: dict[str, Any] | str,
    prev_hash: str,
) -> str:
    payload_str = payload if isinstance(payload, str) else canonical_json(payload)
    canonical = canonical_json(
        {
            "event_id": event_id,
            "event_type": event_type,
            "actor": actor,
            "timestamp": timestamp,
            "payload": payload_str,
            "prev_hash": prev_hash,
        }
    )
    return sha256_hex(canonical)


def anonymisation_token(user_id: str, salt: str = "consentguard-anon") -> str:
    return sha256_hex(f"{salt}:{user_id}")[:12]
