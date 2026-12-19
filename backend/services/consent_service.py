"""Purpose-specific consent management engine with historical event tracking."""
from __future__ import annotations

import json
from typing import Any, Dict, List

from backend.config import AppConfig
from backend.database.db import Database
from backend.services.audit_service import AuditService
from backend.utils.validators import (
    PURPOSE_METADATA,
    SUPPORTED_PURPOSES,
    ValidationError,
    calculate_age,
    utc_now_iso,
    validate_actor,
    validate_purpose,
    validate_user_id,
)


class ConsentService:
    """Manages independent purpose-specific consent records and history."""

    def __init__(self, db: Database, audit: AuditService, config: AppConfig) -> None:
        self.db = db
        self.audit = audit
        self.config = config

    def _require_user(self, user_id: str) -> Dict[str, Any]:
        uid = validate_user_id(user_id)
        user = self.db.query_one("SELECT id, name, email, dob, created_at FROM users WHERE id = ?", (uid,))
        if user is None:
            raise LookupError(f"Customer '{uid}' not found")
        return user

    def _is_minor(self, dob: str | None) -> bool:
        age = calculate_age(dob)
        return age is not None and age < 18

    def _format_record(self, row: Dict[str, Any]) -> Dict[str, Any]:
        try:
            fields = json.loads(row["data_fields_json"])
        except json.JSONDecodeError:
            fields = []
        meta = PURPOSE_METADATA.get(row["purpose"], {})
        return {
            "id": row["id"],
            "user_id": row["user_id"],
            "purpose": row["purpose"],
            "label": meta.get("label", row["purpose"]),
            "description": meta.get("description", ""),
            "lawful_basis": meta.get("lawful_basis", "explicit_consent"),
            "data_fields": fields,
            "status": row["status"],
            "granted_at": row["granted_at"],
            "withdrawn_at": row["withdrawn_at"],
            "consent_version": row["consent_version"],
            "source": row["source"],
            "updated_at": row["updated_at"],
        }

    def get_user_consents(self, user_id: str) -> Dict[str, Any]:
        user = self._require_user(user_id)
        rows = self.db.query_all(
            "SELECT * FROM consents WHERE user_id = ? ORDER BY purpose ASC", (user["id"],)
        )
        by_purpose = {r["purpose"]: self._format_record(r) for r in rows}

        purposes_out: List[Dict[str, Any]] = []
        for purpose in SUPPORTED_PURPOSES:
            if purpose in by_purpose:
                purposes_out.append(by_purpose[purpose])
            else:
                meta = PURPOSE_METADATA[purpose]
                # Order fulfilment is contractually required basis unless explicitly overridden
                inferred_status = "pending"
                purposes_out.append(
                    {
                        "id": None,
                        "user_id": user["id"],
                        "purpose": purpose,
                        "label": meta["label"],
                        "description": meta["description"],
                        "lawful_basis": meta["lawful_basis"],
                        "data_fields": meta["data_fields"],
                        "status": inferred_status,
                        "granted_at": None,
                        "withdrawn_at": None,
                        "consent_version": self.config.consent_version,
                        "source": "unrecorded_default",
                        "updated_at": None,
                    }
                )

        return {
            "user_id": user["id"],
            "is_minor": self._is_minor(user.get("dob")),
            "consents": purposes_out,
        }

    def grant_consent(
        self,
        *,
        user_id: str,
        purpose: str,
        actor: str = "customer",
        reason: str | None = None,
        data_fields: List[str] | None = None,
        consent_version: str | None = None,
        parental_consent_verified: bool = False,
    ) -> Dict[str, Any]:
        user = self._require_user(user_id)
        purp = validate_purpose(purpose)
        clean_actor = validate_actor(actor, default="customer")
        version = (consent_version or self.config.consent_version).strip()[:32]
        now = utc_now_iso()

        if purp == "marketing" and self.config.enforce_minor_marketing_block and self._is_minor(user.get("dob")):
            if not parental_consent_verified:
                raise ValidationError(
                    "Minor account (<18): marketing consent requires verifiable parental consent."
                )

        fields = data_fields if isinstance(data_fields, list) and data_fields else PURPOSE_METADATA[purp]["data_fields"]
        fields_json = json.dumps([str(f)[:64] for f in fields])

        with self.db.transaction() as conn:
            existing = conn.execute(
                "SELECT * FROM consents WHERE user_id = ? AND purpose = ?", (user["id"], purp)
            ).fetchone()
            prev_status = existing["status"] if existing else None

            if existing:
                conn.execute(
                    """
                    UPDATE consents
                    SET data_fields_json = ?, status = 'granted', granted_at = ?,
                        consent_version = ?, source = 'api', updated_at = ?
                    WHERE id = ?
                    """,
                    (fields_json, now, version, now, existing["id"]),
                )
                consent_id = int(existing["id"])
            else:
                cur = conn.execute(
                    """
                    INSERT INTO consents
                    (user_id, purpose, data_fields_json, status, granted_at, withdrawn_at, consent_version, source, updated_at)
                    VALUES (?, ?, ?, 'granted', ?, NULL, ?, 'api', ?)
                    """,
                    (user["id"], purp, fields_json, now, version, now),
                )
                consent_id = int(cur.lastrowid or 0)

            event_type = "REAFFIRMED" if prev_status == "granted" else "GRANTED"
            conn.execute(
                """
                INSERT INTO consent_events
                (consent_id, user_id, purpose, event_type, previous_status, new_status, actor, reason, consent_version, created_at)
                VALUES (?, ?, ?, ?, ?, 'granted', ?, ?, ?, ?)
                """,
                (consent_id, user["id"], purp, event_type, prev_status, clean_actor, reason or "Explicit consent granted", version, now),
            )
            row = dict(conn.execute("SELECT * FROM consents WHERE id = ?", (consent_id,)).fetchone())

        self.audit.record(
            event_type="CONSENT_GRANTED",
            actor=clean_actor,
            payload={
                "user_id": user["id"],
                "purpose": purp,
                "previous_status": prev_status,
                "new_status": "granted",
                "consent_version": version,
                "event_type": event_type,
                "parental_consent_verified": bool(parental_consent_verified),
            },
        )
        return self._format_record(row)

    def withdraw_consent(
        self,
        *,
        user_id: str,
        purpose: str,
        actor: str = "customer",
        reason: str | None = None,
        consent_version: str | None = None,
    ) -> Dict[str, Any]:
        user = self._require_user(user_id)
        purp = validate_purpose(purpose)
        clean_actor = validate_actor(actor, default="customer")
        version = (consent_version or self.config.consent_version).strip()[:32]
        now = utc_now_iso()
        fields_json = json.dumps(PURPOSE_METADATA[purp]["data_fields"])

        with self.db.transaction() as conn:
            existing = conn.execute(
                "SELECT * FROM consents WHERE user_id = ? AND purpose = ?", (user["id"], purp)
            ).fetchone()
            prev_status = existing["status"] if existing else None

            if existing:
                conn.execute(
                    """
                    UPDATE consents
                    SET status = 'withdrawn', withdrawn_at = ?, consent_version = ?, source = 'api', updated_at = ?
                    WHERE id = ?
                    """,
                    (now, version, now, existing["id"]),
                )
                consent_id = int(existing["id"])
            else:
                cur = conn.execute(
                    """
                    INSERT INTO consents
                    (user_id, purpose, data_fields_json, status, granted_at, withdrawn_at, consent_version, source, updated_at)
                    VALUES (?, ?, ?, 'withdrawn', NULL, ?, ?, 'api', ?)
                    """,
                    (user["id"], purp, fields_json, now, version, now),
                )
                consent_id = int(cur.lastrowid or 0)

            event_type = "WITHDRAWAL_REPEATED" if prev_status == "withdrawn" else "WITHDRAWN"
            conn.execute(
                """
                INSERT INTO consent_events
                (consent_id, user_id, purpose, event_type, previous_status, new_status, actor, reason, consent_version, created_at)
                VALUES (?, ?, ?, ?, ?, 'withdrawn', ?, ?, ?, ?)
                """,
                (consent_id, user["id"], purp, event_type, prev_status, clean_actor, reason or "Consent withdrawn", version, now),
            )
            row = dict(conn.execute("SELECT * FROM consents WHERE id = ?", (consent_id,)).fetchone())

        self.audit.record(
            event_type="CONSENT_WITHDRAWN",
            actor=clean_actor,
            payload={
                "user_id": user["id"],
                "purpose": purp,
                "previous_status": prev_status,
                "new_status": "withdrawn",
                "consent_version": version,
                "event_type": event_type,
            },
        )
        return self._format_record(row)

    def check_consent(self, user_id: str, purpose: str) -> Dict[str, Any]:
        """Server-side enforcement check for a single purpose."""
        uid = validate_user_id(user_id)
        purp = validate_purpose(purpose)
        user = self.db.query_one("SELECT id, dob FROM users WHERE id = ?", (uid,))
        if user is None:
            return {"allowed": False, "reason": "USER_NOT_FOUND", "status": None, "user_id": uid, "purpose": purp}

        row = self.db.query_one(
            "SELECT status, consent_version, granted_at, withdrawn_at FROM consents WHERE user_id = ? AND purpose = ?",
            (uid, purp),
        )
        status = row["status"] if row else None

        if status == "granted":
            return {
                "allowed": True,
                "reason": "CONSENT_GRANTED",
                "status": "granted",
                "user_id": uid,
                "purpose": purp,
                "consent_version": row["consent_version"],
            }
        if status == "withdrawn":
            return {
                "allowed": False,
                "reason": "CONSENT_WITHDRAWN",
                "status": "withdrawn",
                "user_id": uid,
                "purpose": purp,
                "withdrawn_at": row["withdrawn_at"],
            }
        return {
            "allowed": False,
            "reason": "CONSENT_NOT_GRANTED",
            "status": status or "missing",
            "user_id": uid,
            "purpose": purp,
        }

    def get_history(self, user_id: str, purpose: str | None = None) -> Dict[str, Any]:
        user = self._require_user(user_id)
        if purpose:
            purp = validate_purpose(purpose)
            rows = self.db.query_all(
                "SELECT * FROM consent_events WHERE user_id = ? AND purpose = ? ORDER BY id DESC",
                (user["id"], purp),
            )
        else:
            rows = self.db.query_all(
                "SELECT * FROM consent_events WHERE user_id = ? ORDER BY id DESC",
                (user["id"],),
            )
        return {"user_id": user["id"], "events": rows, "total": len(rows)}

    def summary(self) -> Dict[str, Any]:
        total_users = int((self.db.query_one("SELECT COUNT(*) AS c FROM users") or {"c": 0})["c"])
        status_rows = self.db.query_all(
            "SELECT status, COUNT(*) AS c FROM consents GROUP BY status"
        )
        counts = {"granted": 0, "withdrawn": 0, "pending": 0}
        for r in status_rows:
            if r["status"] in counts:
                counts[r["status"]] = int(r["c"])

        by_purpose_rows = self.db.query_all(
            "SELECT purpose, status, COUNT(*) AS c FROM consents GROUP BY purpose, status"
        )
        by_purpose: Dict[str, Dict[str, int]] = {
            p: {"granted": 0, "withdrawn": 0, "pending": 0} for p in SUPPORTED_PURPOSES
        }
        for r in by_purpose_rows:
            if r["purpose"] in by_purpose and r["status"] in by_purpose[r["purpose"]]:
                by_purpose[r["purpose"]][r["status"]] = int(r["c"])

        total_events = int((self.db.query_one("SELECT COUNT(*) AS c FROM consent_events") or {"c": 0})["c"])
        marketing_list_count = int((self.db.query_one("SELECT COUNT(*) AS c FROM marketing_list") or {"c": 0})["c"])

        return {
            "total_users": total_users,
            "recorded_consents": sum(counts.values()),
            "granted": counts["granted"],
            "withdrawn": counts["withdrawn"],
            "pending": counts["pending"],
            "total_events": total_events,
            "marketing_list_rows": marketing_list_count,
            "by_purpose": by_purpose,
        }
