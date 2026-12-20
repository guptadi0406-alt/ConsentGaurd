"""Dynamic plain-language customer notice and regulator breach report draft generator."""
from __future__ import annotations

from typing import Any, Dict

from backend.services.incident_service import IncidentService
from backend.utils.validators import utc_now_iso

DRAFT_BANNER = "DRAFT FOR REVIEW – NOT A LEGAL DETERMINATION OR OFFICIAL SUBMISSION."
DRAFT_BANNER_HI = "समीक्षा के लिए मसौदा – यह कानूनी निर्धारण या आधिकारिक प्रस्तुति नहीं है।"

_FIELD_LABELS_HI = {
    "id": "ग्राहक आईडी (id)",
    "user_id": "ग्राहक आईडी (user_id)",
    "name": "नाम (name)",
    "email": "ईमेल पता (email)",
    "phone": "फ़ोन नंबर (phone)",
    "dob": "जन्म तिथि (dob)",
    "city": "शहर (city)",
    "pincode": "पिनकोड (pincode)",
    "address": "पता (address)",
    "ship_address": "डिलीवरी पता (ship_address)",
    "ship_phone": "डिलीवरी फ़ोन नंबर (ship_phone)",
    "order_id": "ऑर्डर संख्या (order_id)",
    "item": "ऑर्डर सामग्री (item)",
    "amount": "राशि (amount)",
    "ticket_id": "सपोर्ट टिकट आईडी (ticket_id)",
    "subject": "टिकट विषय (subject)",
    "message": "सपोर्ट संदेश (message)",
}

_STATUS_LABELS_HI = {
    "DETECTED": "पहचान की गई (DETECTED)",
    "INVESTIGATING": "जाँच जारी है (INVESTIGATING)",
    "SCOPED": "प्रभाव क्षेत्र तय (SCOPED)",
    "CONTAINED": "नियंत्रित (CONTAINED)",
    "RESOLVED": "सुलझा हुआ (RESOLVED)",
}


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
        fields_str_hi = (
            ", ".join(_FIELD_LABELS_HI.get(f, f) for f in inc["exposed_fields"])
            if inc["exposed_fields"]
            else "अभी कोई जानकारी पुष्ट नहीं हुई है"
        )
        is_complete = inc["status"] == "RESOLVED"
        generated_at = utc_now_iso()
        status_hi = _STATUS_LABELS_HI.get(inc["status"], inc["status"])
        ev_info = inc.get("evidence") or {}
        records_count = ev_info.get("records_accessed")
        table_name = ev_info.get("table_name")
        if records_count and table_name:
            what_happened_hi = (
                f"अकाउंट/सिस्टम उपयोगकर्ता '{inc['actor_id']}' द्वारा '{table_name}' रिकॉर्ड "
                f"({records_count} पंक्तियाँ) तक असामान्य या अनधिकृत पहुँच दर्ज की गई। तकनीकी कारण: {inc['reason']}"
            )
        else:
            what_happened_hi = f"एक डेटा-पहुँच घटना का पता चला है। तकनीकी कारण: {inc['reason']}"

        customer_notice_text_hi = "\n".join(
            [
                DRAFT_BANNER_HI,
                f"संदर्भ संख्या: {inc['id']}",
                f"तैयार किया गया: {generated_at}",
                "",
                "विषय: आपके खाते की जानकारी से संबंधित महत्वपूर्ण सूचना",
                "",
                "नमस्ते,",
                "",
                f"हम आपको {inc['detected_at']} को दर्ज की गई एक डेटा-पहुँच घटना के बारे में सूचित कर रहे हैं।",
                "",
                "क्या हुआ:",
                what_happened_hi,
                "",
                "कौन सी जानकारी प्रभावित हुई:",
                fields_str_hi,
                "",
                "क्या जाँच पूरी हो चुकी है?",
                (
                    "हाँ — हमारी समीक्षा अभी 'सुलझा हुआ (RESOLVED)' के रूप में दर्ज है। पारदर्शिता के लिए यह सारांश साझा किया जा रहा है।"
                    if is_complete
                    else f"अभी नहीं — हमारी जाँच इस समय '{status_hi}' चरण में है।"
                ),
                "",
                "हम क्या कर रहे हैं:",
                "हमारी गोपनीयता और सुरक्षा टीम ने इस घटना को लॉग कर लिया है, प्रभावित रिकॉर्ड की सटीक पहचान की है, "
                "छेड़छाड़-रोधी (SHA-256) ऑडिट लॉग सुरक्षित रखा है, और एक्सेस अनुमतियों की समीक्षा कर रही है।",
                "",
                "आप क्या कर सकते हैं:",
                "किसी भी संदिग्ध संदेश या कॉल से सावधान रहें और अपनी सहमति विकल्पों को Consent पोर्टल में कभी भी बदलें या वापस लें।",
                "",
                "भेजने की स्थिति: भेजी नहीं गई — यह केवल मसौदा है; किसी भी ग्राहक संपर्क से पहले मानव DPO अनुमोदन आवश्यक है।",
            ]
        )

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
            "customer_notification_draft_hi": {
                "language": "hi",
                "label": DRAFT_BANNER_HI,
                "subject": f"आपके खाते की जानकारी से संबंधित महत्वपूर्ण सूचना ({inc['id']})",
                "what_happened": what_happened_hi,
                "information_involved": inc["exposed_fields"],
                "investigation_complete": is_complete,
                "status": status_hi,
                "action_taken": "घटना को लॉग किया गया, प्रभावित रिकॉर्ड पहचाने गए और DPO समीक्षा के लिए रखा गया है।",
                "text": customer_notice_text_hi,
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
