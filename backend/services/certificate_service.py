"""Generates verifiable PDF erasure certificates from actual task outcomes."""
from __future__ import annotations

import json
import uuid
from pathlib import Path
from typing import Any, Dict

from backend.config import AppConfig
from backend.database.db import Database
from backend.services.audit_service import AuditService
from backend.services.erasure_service import ErasureService
from backend.utils.file_ops import atomic_write_bytes
from backend.utils.hashing import canonical_json, sha256_hex
from backend.utils.pdf_writer import SimplePDFBuilder
from backend.utils.validators import utc_now_iso, validate_safe_id


class CertificateService:
    """Issues downloadable PDF erasure certificates with cryptographic integrity references."""

    def __init__(
        self,
        db: Database,
        erasure: ErasureService,
        audit: AuditService,
        config: AppConfig,
    ) -> None:
        self.db = db
        self.erasure = erasure
        self.audit = audit
        self.config = config

    def get_or_generate_certificate(self, request_id: str, *, actor: str = "dpo") -> Dict[str, Any]:
        rid = validate_safe_id(request_id, "request_id")
        req = self.erasure.get_request(rid)

        if req["status"] not in ("COMPLETED", "PARTIAL_MANUAL_REVIEW"):
            raise ValueError(
                f"Cannot issue erasure certificate while request status is '{req['status']}'. "
                "Certificates require verified execution without failed tasks."
            )

        existing = self.db.query_one("SELECT * FROM erasure_certificates WHERE request_id = ?", (rid,))
        verification_now = req["verification"] or {}
        if existing and existing.get("pdf_path") and Path(existing["pdf_path"]).exists():
            try:
                existing_payload = json.loads(existing["payload_json"])
            except json.JSONDecodeError:
                existing_payload = {}
            is_fresh = (
                existing["verification_status"] == verification_now.get("verification_status")
                and existing_payload.get("request_status") == req["status"]
                and existing_payload.get("completed_at") == req["completed_at"]
            )
            if is_fresh:
                return {
                    "id": existing["id"],
                    "request_id": existing["request_id"],
                    "user_id": existing["user_id"],
                    "issued_at": existing["issued_at"],
                    "verification_status": existing["verification_status"],
                    "integrity_hash": existing["integrity_hash"],
                    "pdf_path": existing["pdf_path"],
                    "payload": existing_payload,
                }

        cert_id = existing["id"] if existing else f"CERT-{uuid.uuid4().hex[:10].upper()}"
        issued_at = utc_now_iso()
        tasks = req["tasks"]
        verification = req["verification"] or {}
        summary = req["summary"] or {}
        audit_check = self.audit.verify_chain()

        categories = sorted({t["storage_type"] for t in tasks if t["records_matched"] > 0})
        payload: Dict[str, Any] = {
            "label": "DRAFT FOR REVIEW - NOT A LEGAL DETERMINATION OR OFFICIAL SUBMISSION",
            "certificate_id": cert_id,
            "request_id": rid,
            "customer_id": req["user_id"],
            "requested_at": req["requested_at"],
            "completed_at": req["completed_at"],
            "issued_at": issued_at,
            "request_status": req["status"],
            "verification_status": verification.get("verification_status", "UNKNOWN"),
            "data_categories_processed": categories,
            "storage_locations_scanned": [t["storage_location"] for t in tasks],
            "records_deleted": int(summary.get("records_deleted", 0)),
            "records_anonymised": int(summary.get("records_anonymised", 0)),
            "failed_tasks": [t["storage_location"] for t in tasks if t["status"] == "FAILED"],
            "manual_review_tasks": [t["storage_location"] for t in tasks if t["status"] == "MANUAL_REVIEW"],
            "audit_chain_head_hash": audit_check["head_hash"],
            "audit_chain_valid": audit_check["valid"],
            "limitations": (
                "Automated erasure covers local SQLite, logs, cache, analytics, and export files only. "
                "Immutable backup archives marked MANUAL_REVIEW and external third-party processors are "
                "disclosed separately and not claimed deleted."
            ),
        }
        integrity_hash = sha256_hex(canonical_json(payload))
        payload["integrity_hash"] = integrity_hash

        # Render genuine PDF 1.4 document
        pdf = SimplePDFBuilder()
        pdf.add_line("CONSENTGUARD - DATA ERASURE CERTIFICATE", font="F2", size=14, color_rgb=(0.14, 0.25, 0.19))
        pdf.add_line(
            "DRAFT FOR REVIEW - NOT A LEGAL DETERMINATION OR OFFICIAL CERTIFICATION",
            font="F2",
            size=9,
            color_rgb=(0.66, 0.46, 0.12),
        )
        pdf.draw_rule(gap_before=6, gap_after=12)

        pdf.add_kv("Certificate ID", cert_id)
        pdf.add_kv("Request ID", rid)
        pdf.add_kv("Customer ID", req["user_id"])
        pdf.add_kv("Request Timestamp", str(req["requested_at"]))
        pdf.add_kv("Completion Timestamp", str(req["completed_at"] or "N/A"))
        pdf.add_kv("Certificate Issued", issued_at)
        pdf.add_kv("Overall Status", req["status"])
        pdf.add_kv("Verification Status", str(payload["verification_status"]))
        pdf.add_kv("Records Deleted", str(payload["records_deleted"]))
        pdf.add_kv("Records Anonymised", str(payload["records_anonymised"]))
        pdf.add_kv("Failed Tasks", str(len(payload["failed_tasks"])))
        pdf.add_kv("Manual Review Tasks", str(len(payload["manual_review_tasks"])))
        pdf.draw_rule(gap_before=8, gap_after=10)

        pdf.add_line("Storage Task Breakdown", font="F2", size=11)
        pdf.add_spacer(4)
        for t in tasks:
            line = (
                f"{t['storage_type']:17s} | {t['status']:18s} | "
                f"match={t['records_matched']} del={t['records_deleted']} anon={t['records_anonymised']}"
            )
            pdf.add_line(line, font="F3", size=8, leading=11.5)

        pdf.draw_rule(gap_before=10, gap_after=10)
        pdf.add_line("Cryptographic Integrity References", font="F2", size=11)
        pdf.add_spacer(4)
        pdf.add_line(f"Certificate SHA-256: {integrity_hash}", font="F3", size=8, leading=12)
        pdf.add_line(f"Audit Chain Head:    {audit_check['head_hash']}", font="F3", size=8, leading=12)
        pdf.add_line(f"Audit Chain Valid:   {audit_check['valid']}", font="F3", size=8, leading=12)

        pdf.draw_rule(gap_before=10, gap_after=10)
        pdf.add_line("Disclosures & Scope Limitations", font="F2", size=11)
        pdf.add_spacer(3)
        pdf.add_line(payload["limitations"], font="F1", size=9, leading=13)
        if payload["manual_review_tasks"]:
            pdf.add_spacer(4)
            pdf.add_line(
                "Pending manual review stores: " + ", ".join(payload["manual_review_tasks"]),
                font="F1",
                size=9,
                color_rgb=(0.66, 0.46, 0.12),
            )

        pdf_bytes = pdf.build()
        self.config.certificates_dir.mkdir(parents=True, exist_ok=True)
        pdf_path = self.config.certificates_dir / f"{cert_id}.pdf"
        atomic_write_bytes(pdf_path, pdf_bytes)

        with self.db.transaction() as conn:
            conn.execute(
                """
                INSERT OR REPLACE INTO erasure_certificates
                (id, request_id, user_id, issued_at, verification_status, integrity_hash, pdf_path, payload_json)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    cert_id,
                    rid,
                    req["user_id"],
                    issued_at,
                    payload["verification_status"],
                    integrity_hash,
                    str(pdf_path),
                    canonical_json(payload),
                ),
            )

        self.audit.record(
            event_type="ERASURE_CERTIFICATE_ISSUED",
            actor=actor,
            payload={
                "certificate_id": cert_id,
                "request_id": rid,
                "user_id": req["user_id"],
                "verification_status": payload["verification_status"],
                "integrity_hash": integrity_hash,
            },
        )
        return {
            "id": cert_id,
            "request_id": rid,
            "user_id": req["user_id"],
            "issued_at": issued_at,
            "verification_status": payload["verification_status"],
            "integrity_hash": integrity_hash,
            "pdf_path": str(pdf_path),
            "payload": payload,
        }
