"""Input validation, phone normalisation, and safe path utilities."""
from __future__ import annotations

import datetime as dt
import re
from pathlib import Path
from typing import Any, List, Set

SUPPORTED_PURPOSES = (
    "order_fulfilment",
    "customer_support",
    "marketing",
    "analytics",
    "third_party_sharing",
)

PURPOSE_METADATA = {
    "order_fulfilment": {
        "label": "Order Fulfilment",
        "description": "Process order items, shipping address, and phone to deliver purchases.",
        "data_fields": ["name", "ship_address", "ship_phone", "pincode", "order_history"],
        "lawful_basis": "legitimate_use_contract",
        "required": True,
    },
    "customer_support": {
        "label": "Customer Support",
        "description": "Process contact details and support messages to resolve inquiries.",
        "data_fields": ["name", "email", "phone", "ticket_message"],
        "lawful_basis": "voluntary_request",
        "required": False,
    },
    "marketing": {
        "label": "Marketing Communications",
        "description": "Send promotional SMS or email offers and festive updates.",
        "data_fields": ["name", "email", "phone", "segment"],
        "lawful_basis": "explicit_consent",
        "required": False,
    },
    "analytics": {
        "label": "Analytics & Personalization",
        "description": "Analyse browsing events, device metrics, and product preferences.",
        "data_fields": ["user_id", "device", "city", "phone_hash_hint", "events"],
        "lawful_basis": "explicit_consent",
        "required": False,
    },
    "third_party_sharing": {
        "label": "Third-Party Sharing",
        "description": "Share limited contact fields with authorised external processors.",
        "data_fields": ["name", "city", "pincode", "phone"],
        "lawful_basis": "explicit_consent",
        "required": False,
    },
}

ALLOWED_SEED_TABLES = ("users", "orders", "tickets")
ALLOWED_INCIDENT_STATUSES = ("DETECTED", "INVESTIGATING", "SCOPED", "CONTAINED", "RESOLVED")
ALLOWED_SEVERITIES = ("CRITICAL", "HIGH", "MEDIUM", "LOW")
ALLOWED_RETENTION_ACTIONS = ("DELETE", "ANONYMISE", "ARCHIVE_REVIEW", "MANUAL_REVIEW")

_USER_ID_RE = re.compile(r"^[A-Za-z0-9_-]{3,40}$")
_SAFE_ID_RE = re.compile(r"^[A-Za-z0-9_.:-]{2,64}$")
_ACTOR_RE = re.compile(r"^[A-Za-z0-9_@.-]{1,64}$")


class ValidationError(ValueError):
    """Raised when client input fails backend validation."""


def validate_user_id(user_id: Any) -> str:
    if not isinstance(user_id, str):
        raise ValidationError("user_id must be a string")
    val = user_id.strip()
    if not _USER_ID_RE.match(val):
        raise ValidationError("Invalid user_id format")
    return val


def validate_safe_id(value: Any, field_name: str = "id") -> str:
    if not isinstance(value, str):
        raise ValidationError(f"{field_name} must be a string")
    val = value.strip()
    if not _SAFE_ID_RE.match(val):
        raise ValidationError(f"Invalid {field_name} format")
    return val


def validate_actor(actor: Any, default: str = "system") -> str:
    if actor is None or (isinstance(actor, str) and not actor.strip()):
        return default
    if not isinstance(actor, str):
        return default
    val = actor.strip()
    return val if _ACTOR_RE.match(val) else default


def validate_purpose(purpose: Any) -> str:
    if not isinstance(purpose, str):
        raise ValidationError("purpose must be a string")
    val = purpose.strip().lower()
    if val not in SUPPORTED_PURPOSES:
        raise ValidationError(
            f"Unsupported purpose '{val}'. Allowed: {', '.join(SUPPORTED_PURPOSES)}"
        )
    return val


def validate_seed_table(table: Any) -> str:
    if not isinstance(table, str):
        raise ValidationError("table must be a string")
    val = table.strip().lower()
    if val not in ALLOWED_SEED_TABLES:
        raise ValidationError(
            f"Unsupported table '{val}'. Allowed: {', '.join(ALLOWED_SEED_TABLES)}"
        )
    return val


def validate_incident_status(status: Any) -> str:
    if not isinstance(status, str):
        raise ValidationError("status must be a string")
    val = status.strip().upper()
    if val not in ALLOWED_INCIDENT_STATUSES:
        raise ValidationError(
            f"Invalid status '{val}'. Allowed: {', '.join(ALLOWED_INCIDENT_STATUSES)}"
        )
    return val


def validate_retention_action(action: Any) -> str:
    if not isinstance(action, str):
        raise ValidationError("action must be a string")
    val = action.strip().upper()
    if val not in ALLOWED_RETENTION_ACTIONS:
        raise ValidationError(
            f"Invalid action '{val}'. Allowed: {', '.join(ALLOWED_RETENTION_ACTIONS)}"
        )
    return val


def validate_positive_int(value: Any, field_name: str, *, allow_zero: bool = False, max_value: int = 36500) -> int:
    if isinstance(value, bool) or not isinstance(value, (int, float, str)):
        raise ValidationError(f"{field_name} must be an integer")
    try:
        num = int(value)
    except (TypeError, ValueError) as exc:
        raise ValidationError(f"{field_name} must be an integer") from exc
    minimum = 0 if allow_zero else 1
    if num < minimum or num > max_value:
        raise ValidationError(f"{field_name} must be between {minimum} and {max_value}")
    return num


def validate_severity(severity: Any) -> str:
    if not isinstance(severity, str):
        raise ValidationError("severity must be a string")
    val = severity.strip().upper()
    if val not in ALLOWED_SEVERITIES:
        raise ValidationError(f"Invalid severity '{val}'. Allowed: {', '.join(ALLOWED_SEVERITIES)}")
    return val


def parse_bool(value: Any, field_name: str = "value", *, default: bool = False) -> bool:
    """Strictly parse JSON booleans and common string forms without truthy 'false' bugs."""
    if value is None:
        return default
    if isinstance(value, bool):
        return value
    if isinstance(value, int) and value in (0, 1):
        return bool(value)
    if isinstance(value, str):
        low = value.strip().lower()
        if low in ("true", "1", "yes", "on"):
            return True
        if low in ("false", "0", "no", "off", ""):
            return False
    raise ValidationError(f"{field_name} must be a boolean")


def validate_non_empty_str(value: Any, field_name: str, max_len: int = 200) -> str:
    if not isinstance(value, str):
        raise ValidationError(f"{field_name} must be a string")
    val = value.strip()
    if not val:
        raise ValidationError(f"{field_name} cannot be empty")
    if len(val) > max_len:
        raise ValidationError(f"{field_name} exceeds maximum length of {max_len}")
    return val


def normalize_phone(raw: str | None) -> str:
    """Extract canonical 10-digit local phone number when possible."""
    if not raw:
        return ""
    digits = re.sub(r"\D+", "", raw)
    if len(digits) == 12 and digits.startswith("91"):
        return digits[2:]
    if len(digits) == 11 and digits.startswith("0"):
        return digits[1:]
    return digits


def build_phone_variants(phone: str | None) -> List[str]:
    """Return all formatting variants observed in the seed application."""
    norm = normalize_phone(phone)
    if not norm:
        return []
    variants: Set[str] = {norm}
    if len(norm) == 10:
        variants.add(f"+91 {norm[:5]} {norm[5:]}")
        variants.add(f"+91-{norm}")
        variants.add(f"+91{norm}")
        variants.add(f"0{norm[:5]}-{norm[5:]}")
        variants.add(f"0{norm}")
        variants.add(f"{norm[:5]} {norm[5:]}")
        variants.add(f"{norm[:5]}-{norm[5:]}")
    return sorted(variants, key=len, reverse=True)


def build_phone_regex(phone: str | None) -> re.Pattern[str] | None:
    """Compile a boundary-safe regex matching any formatting of a 10-digit phone."""
    norm = normalize_phone(phone)
    if len(norm) < 10:
        return None
    left, right = norm[:5], norm[5:]
    # Require non-digit boundaries so we never partially match another number
    pattern = rf"(?<!\d)(?:\+?91[\s-]?|0)?{re.escape(left)}[\s-]?{re.escape(right)}(?!\d)"
    return re.compile(pattern)


def safe_resolve_under(base_dir: Path, relative_or_name: str) -> Path:
    """Resolve a path strictly inside base_dir, defending against traversal."""
    if not relative_or_name or "\x00" in relative_or_name:
        raise ValidationError("Invalid file path")
    base = base_dir.resolve()
    candidate = (base / relative_or_name).resolve()
    try:
        candidate.relative_to(base)
    except ValueError as exc:
        raise ValidationError("Path traversal rejected") from exc
    return candidate


def calculate_age(dob_iso: str | None, ref_date: dt.date | None = None) -> int | None:
    if not dob_iso:
        return None
    try:
        dob = dt.date.fromisoformat(dob_iso[:10])
    except ValueError:
        return None
    today = ref_date or dt.date.today()
    return today.year - dob.year - ((today.month, today.day) < (dob.month, dob.day))


def minor_dob_cutoff(ref_date: dt.date | None = None) -> str:
    """Return ISO YYYY-MM-DD cutoff where dob > cutoff means strictly under 18."""
    today = ref_date or dt.date.today()
    try:
        cutoff = today.replace(year=today.year - 18)
    except ValueError:
        cutoff = today.replace(year=today.year - 18, day=28)
    return cutoff.isoformat()


def relative_storage_path(path: Path, base_dir: Path) -> str:
    """Return path relative to base_dir when possible, otherwise filename."""
    try:
        return str(path.resolve().relative_to(base_dir.resolve()))
    except ValueError:
        return path.name


def build_subject_matchers(
    user_id: str,
    email: str | None = None,
    phone: str | None = None,
) -> dict[str, Any]:
    """Build boundary-safe regex matchers shared by discovery and erasure."""
    uid_re = re.compile(rf"(?<![A-Za-z0-9_]){re.escape(user_id)}(?![A-Za-z0-9_])")
    clean_email = (email or "").strip().lower()
    email_re = (
        re.compile(rf"(?<![A-Za-z0-9._%+-]){re.escape(clean_email)}(?![A-Za-z0-9.-])", re.IGNORECASE)
        if clean_email and not clean_email.endswith("@redacted.invalid")
        else None
    )
    norm_phone = normalize_phone(phone) if phone and phone != "REDACTED" else ""
    phone_re = build_phone_regex(norm_phone) if len(norm_phone) >= 10 else None
    return {
        "user_id": user_id,
        "uid_re": uid_re,
        "email": clean_email,
        "email_re": email_re,
        "norm_phone": norm_phone,
        "phone_re": phone_re,
    }


def utc_now_iso() -> str:
    return dt.datetime.now(dt.timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")
