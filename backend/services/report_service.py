"""Dynamic plain-language customer notice and regulator breach report draft generator."""
from __future__ import annotations

from typing import Any, Dict

from backend.services.incident_service import IncidentService
from backend.utils.validators import utc_now_iso

DRAFT_BANNER = "DRAFT FOR REVIEW – NOT A LEGAL DETERMINATION OR OFFICIAL SUBMISSION."


class ReportService:
    """Builds customer notification and regulator report drafts from real incident records."""

    def __init__(self, incidents: IncidentService) -> None:
        self.incidents = incidents

    def generate_incident_reports(self, incident_id: str) -> Dict[str, Any]:
        inc = self.incidents.get_incident(incident_id)
        affected = self.incidents.get_affected_customers(incident_id, page=1, limit=50)
        matched_rules = (inc.get("evidence") or {}).get("matched_rules") or [
            {"rule_id": inc["rule_id"], "rule_name": inc["rule_name"], "severity": inc["severity"], "reason": inc["reason"]}
        ]
        fields_str = ", ".join(inc["exposed_fields"]) if inc["exposed_fields"] else "None confirmed"
        is_complete = inc["status"] == "RESOLVED"
        generated_at = utc_now_iso()

        customer_notice_text = "\n".join(
            [
                DRAFT_BANNER,
                f"Reference: {inc['id']}",
                f"Generated: {generated_at}",
                "",
                "Subject: Important update about your account information",
                "",
                "Hello,",
                "",
                f"We are writing to share details about a data-access event detected on {inc['detected_at']}.",
                "",
                "What happened:",
                inc["reason"],
                "",
                "What information was involved:",
                fields_str,
                "",
                "Is the investigation complete?",
                (
                    "Yes — our review is currently marked RESOLVED. We are sharing this summary for transparency."
                    if is_complete
                    else f"Not yet — our investigation is currently in '{inc['status']}' status."
                ),
                "",
                "What we are doing:",
                "Our privacy and security team has logged this event, scoped the exact records involved, "
                "preserved a tamper-evident audit trail, and is reviewing access permissions.",
                "",
                "Delivery status: NOT SENT — draft only; requires human DPO approval before any outreach.",
            ]
        )

        regulator_report_text = "\n".join(
            [
                DRAFT_BANNER,
                f"Incident ID: {inc['id']}",
                f"Generated: {generated_at}",
                f"Severity: {inc['severity']}",
                f"Investigation Status: {inc['status']}",
                "",
                "1. Incident Summary",
                f"   {inc['reason']}",
                "",
                "2. Detection Method & Rules Triggered",
                *[
                    f"   - {r['rule_id']} ({r['severity']}): {r['rule_name']} — {r['reason']}"
                    for r in matched_rules
                ],
                "",
                "3. Incident Timeline",
                f"   - Detected at: {inc['detected_at']}",
                f"   - Last updated: {inc['updated_at']}",
                f"   - Resolved at: {inc['resolved_at'] or 'Pending'}",
                "",
                "4. Affected Individuals & Exposure Scope",
                f"   - Responsible actor: {inc['actor_id']}",
                f"   - Access event reference: {inc['access_event_id'] or 'N/A'}",
                f"   - Confirmed affected customers (from shop.db): {inc['affected_count']}",
                f"   - Sample affected IDs: {', '.join(i['user_id'] for i in affected['items'][:10]) or 'None'}",
                "",
                "5. Data Categories Exposed",
                f"   {fields_str}",
                "",
                "6. Containment Measures",
                "   - Incident scoped and recorded in security_incidents and incident_affected_customers.",
                "   - Audit record appended to SHA-256 hash-chained privacy_audit table.",
                "   - Recommended controls: enforce RBAC on /api/admin/export and consent checks on /api/marketing/send.",
                "",
                "7. Remaining Uncertainties",
                "   - Confirm whether exported files were copied outside the local server environment.",
                "   - External third-party recipients are outside automated local telemetry.",
                "",
                "Submission status: NOT SUBMITTED — draft only.",
            ]
        )

        return {
            "label": DRAFT_BANNER,
            "incident_id": inc["id"],
            "generated_at": generated_at,
            "delivery_status": "NOT_SENT_DRAFT_ONLY",
            "customer_notification_draft": {
                "subject": f"Important update about your account information ({inc['id']})",
                "what_happened": inc["reason"],
                "information_involved": inc["exposed_fields"],
                "investigation_complete": is_complete,
                "status": inc["status"],
                "action_taken": "Event scoped, audit-logged, and queued for DPO access-control review.",
                "text": customer_notice_text,
            },
            "regulator_report_draft": {
                "incident_summary": inc["reason"],
                "detection_method": [r["rule_id"] for r in matched_rules],
                "timeline": {
                    "detected_at": inc["detected_at"],
                    "updated_at": inc["updated_at"],
                    "resolved_at": inc["resolved_at"],
                },
                "affected_individuals_count": inc["affected_count"],
                "data_categories_exposed": inc["exposed_fields"],
                "actor_id": inc["actor_id"],
                "investigation_status": inc["status"],
                "remaining_uncertainties": [
                    "Confirm whether exported payloads were stored outside the local host.",
                    "External third-party processor logs are outside local seed visibility.",
                ],
                "text": regulator_report_text,
            },
        }
