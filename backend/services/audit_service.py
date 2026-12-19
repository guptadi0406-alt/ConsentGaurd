"""Thread-safe SHA-256 hash-chained privacy audit ledger service.

Note: A hash chain provides tamper-evidence (detects edits/deletions/reordering
relative to the stored chain), but does not by itself make a writable SQLite file
physically immutable against an attacker with full filesystem/admin access.
"""
from __future__ import annotations

import json
import uuid
from typing import Any, Dict, List

from backend.database.db import Database
from backend.utils.hashing import GENESIS_HASH, canonical_json, compute_audit_hash
from backend.utils.validators import utc_now_iso, validate_actor

# Keys stripped from audit payloads to avoid storing unnecessary sensitive PII
_SENSITIVE_PAYLOAD_KEYS = {"email", "phone", "ship_phone", "address", "ship_address", "dob", "message", "ticket_message"}


def _scrub_payload(value: Any) -> Any:
    if isinstance(value, dict):
        out: Dict[str, Any] = {}
        for k, v in value.items():
            if k.lower() in _SENSITIVE_PAYLOAD_KEYS:
                out[k] = "[OMITTED_PII]"
            else:
                out[k] = _scrub_payload(v)
        return out
    if isinstance(value, list):
        return [_scrub_payload(item) for item in value]
    return value


class AuditService:
    """Append-only canonical SHA-256 hash-chained audit trail."""

    def __init__(self, db: Database) -> None:
        self.db = db

    def record(
        self,
        *,
        event_type: str,
        actor: str,
        payload: Dict[str, Any] | None = None,
        timestamp: str | None = None,
        event_id: str | None = None,
    ) -> Dict[str, Any]:
        clean_actor = validate_actor(actor, default="system")
        clean_type = str(event_type).strip().upper()[:64] or "UNKNOWN"
        ts = timestamp or utc_now_iso()
        eid = event_id or f"AUD-{uuid.uuid4().hex[:12].upper()}"
        safe_payload = _scrub_payload(payload or {})
        payload_json = canonical_json(safe_payload)

        with self.db.transaction() as conn:
            last = conn.execute(
                "SELECT curr_hash FROM privacy_audit ORDER BY seq DESC LIMIT 1"
            ).fetchone()
            prev_hash = last["curr_hash"] if last is not None else GENESIS_HASH
            curr_hash = compute_audit_hash(
                event_id=eid,
                event_type=clean_type,
                actor=clean_actor,
                timestamp=ts,
                payload=payload_json,
                prev_hash=prev_hash,
            )
            cur = conn.execute(
                """
                INSERT INTO privacy_audit (event_id, event_type, actor, timestamp, payload_json, prev_hash, curr_hash)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (eid, clean_type, clean_actor, ts, payload_json, prev_hash, curr_hash),
            )
            seq = int(cur.lastrowid or 0)

        return {
            "seq": seq,
            "event_id": eid,
            "event_type": clean_type,
            "actor": clean_actor,
            "timestamp": ts,
            "payload": safe_payload,
            "prev_hash": prev_hash,
            "curr_hash": curr_hash,
        }

    def list_events(
        self,
        *,
        event_type: str | None = None,
        actor: str | None = None,
        search: str | None = None,
        page: int = 1,
        limit: int = 50,
    ) -> Dict[str, Any]:
        where: List[str] = []
        params: List[Any] = []
        if event_type:
            where.append("event_type = ?")
            params.append(event_type.strip().upper())
        if actor:
            where.append("actor = ?")
            params.append(actor.strip())
        if search:
            like = f"%{search.strip()}%"
            where.append("(event_id LIKE ? OR actor LIKE ? OR event_type LIKE ? OR payload_json LIKE ?)")
            params.extend([like, like, like, like])

        clause = ("WHERE " + " AND ".join(where)) if where else ""
        total_row = self.db.query_one(f"SELECT COUNT(*) AS c FROM privacy_audit {clause}", params)
        total = int(total_row["c"]) if total_row else 0
        offset = (page - 1) * limit
        rows = self.db.query_all(
            f"SELECT seq, event_id, event_type, actor, timestamp, payload_json, prev_hash, curr_hash "
            f"FROM privacy_audit {clause} ORDER BY seq DESC LIMIT ? OFFSET ?",
            [*params, limit, offset],
        )
        items = []
        for r in rows:
            try:
                payload_obj = json.loads(r["payload_json"])
            except json.JSONDecodeError:
                payload_obj = {"raw": r["payload_json"]}
            items.append(
                {
                    "seq": r["seq"],
                    "event_id": r["event_id"],
                    "event_type": r["event_type"],
                    "actor": r["actor"],
                    "timestamp": r["timestamp"],
                    "payload": payload_obj,
                    "prev_hash": r["prev_hash"],
                    "curr_hash": r["curr_hash"],
                }
            )
        return {
            "items": items,
            "pagination": {"page": page, "limit": limit, "total": total},
        }

    def summary(self) -> Dict[str, Any]:
        total = int((self.db.query_one("SELECT COUNT(*) AS c FROM privacy_audit") or {"c": 0})["c"])
        by_type_rows = self.db.query_all(
            "SELECT event_type, COUNT(*) AS count FROM privacy_audit GROUP BY event_type ORDER BY count DESC"
        )
        by_type = {r["event_type"]: int(r["count"]) for r in by_type_rows}
        latest = self.db.query_one(
            "SELECT event_id, event_type, timestamp, curr_hash FROM privacy_audit ORDER BY seq DESC LIMIT 1"
        )
        verification = self.verify_chain()
        return {
            "total_events": total,
            "events_by_type": by_type,
            "latest_event": latest,
            "integrity_valid": verification["valid"],
            "checked_events": verification["checked_events"],
            "broken_at_event_id": verification["broken_at_event_id"],
            "note": (
                "Hash-chain verification provides tamper-evidence against silent modification "
                "relative to the chain; it does not make a writable database physically immutable."
            ),
        }

    def verify_chain(self) -> Dict[str, Any]:
        rows = self.db.query_all(
            "SELECT seq, event_id, event_type, actor, timestamp, payload_json, prev_hash, curr_hash "
            "FROM privacy_audit ORDER BY seq ASC"
        )
        expected_prev = GENESIS_HASH
        broken_at_seq: int | None = None
        broken_at_event_id: str | None = None
        failure_reason: str | None = None
        previous_seq: int | None = None

        for r in rows:
            if previous_seq is not None and r["seq"] != previous_seq + 1:
                broken_at_seq = r["seq"]
                broken_at_event_id = r["event_id"]
                failure_reason = f"Sequence gap detected between seq {previous_seq} and {r['seq']} (possible row deletion)."
                break

            if r["prev_hash"] != expected_prev:
                broken_at_seq = r["seq"]
                broken_at_event_id = r["event_id"]
                failure_reason = "prev_hash mismatch against preceding event digest."
                break

            recomputed = compute_audit_hash(
                event_id=r["event_id"],
                event_type=r["event_type"],
                actor=r["actor"],
                timestamp=r["timestamp"],
                payload=r["payload_json"],
                prev_hash=r["prev_hash"],
            )
            if recomputed != r["curr_hash"]:
                broken_at_seq = r["seq"]
                broken_at_event_id = r["event_id"]
                failure_reason = "curr_hash mismatch — event payload or metadata was altered."
                break

            expected_prev = r["curr_hash"]
            previous_seq = r["seq"]

        return {
            "valid": broken_at_seq is None,
            "checked_events": len(rows),
            "broken_at_seq": broken_at_seq,
            "broken_at_event_id": broken_at_event_id,
            "failure_reason": failure_reason,
            "head_hash": expected_prev if rows else GENESIS_HASH,
            "verified_at": utc_now_iso(),
            "limitation": (
                "SHA-256 hash chaining detects edits/deletions within the chain unless the entire "
                "chain is rewritten from genesis by an attacker with write access."
            ),
        }
