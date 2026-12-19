"""Environment-driven configuration for the ConsentGuard backend."""
from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path
from typing import Tuple


def _load_dotenv(env_path: Path) -> None:
    """Minimal stdlib .env loader; existing OS environment variables always win."""
    if not env_path.is_file():
        return
    try:
        lines = env_path.read_text(encoding="utf-8").splitlines()
    except OSError:
        return
    for raw in lines:
        line = raw.strip()
        if not line or line.startswith("#"):
            continue
        if line.startswith("export "):
            line = line[7:].strip()
        if "=" not in line:
            continue
        key, val = line.split("=", 1)
        key = key.strip()
        val = val.strip()
        if not key:
            continue
        if len(val) >= 2 and val[0] == val[-1] and val[0] in ("'", '"'):
            val = val[1:-1]
        os.environ.setdefault(key, val)


def _parse_int(name: str, default: int) -> int:
    raw = os.environ.get(name)
    if raw is None or raw.strip() == "":
        return default
    try:
        return int(raw.strip())
    except ValueError:
        return default


def _parse_bool(name: str, default: bool) -> bool:
    raw = os.environ.get(name)
    if raw is None:
        return default
    return raw.strip().lower() in ("1", "true", "yes", "on")


def _parse_origins(raw: str | None) -> Tuple[str, ...]:
    if not raw:
        return (
            "http://localhost:5173",
            "http://127.0.0.1:5173",
            "http://localhost:4173",
            "http://127.0.0.1:4173",
        )
    parts = [p.strip().rstrip("/") for p in raw.split(",") if p.strip()]
    return tuple(parts)


@dataclass(frozen=True)
class AppConfig:
    base_dir: Path
    db_path: Path
    app_log_path: Path
    access_log_path: Path
    cache_path: Path
    analytics_dir: Path
    exports_dir: Path
    backups_dir: Path
    certificates_dir: Path
    reports_dir: Path
    demo_backup_restore_dir: Path

    host: str = "127.0.0.1"
    port: int = 8000
    allowed_origins: Tuple[str, ...] = field(
        default_factory=lambda: (
            "http://localhost:5173",
            "http://127.0.0.1:5173",
            "http://localhost:4173",
            "http://127.0.0.1:4173",
        )
    )
    max_body_bytes: int = 1024 * 1024  # 1 MiB request cap

    # Explainable breach-detection thresholds
    bulk_export_threshold: int = 50
    unusual_export_volume_threshold: int = 200
    repeated_access_threshold: int = 5
    repeated_access_window_minutes: int = 10
    allowed_export_roles: Tuple[str, ...] = ("dpo", "privacy_admin", "security_admin")
    allowed_user_read_roles: Tuple[str, ...] = (
        "support",
        "dpo",
        "privacy_admin",
        "security_admin",
        "staff",
        "service",
    )

    # Optional API key (empty keeps local dev proxy plug-and-play)
    api_key: str = ""
    enforce_minor_marketing_block: bool = True
    consent_version: str = "v1.0"
    reference_year: int = 2026

    # Lightweight scheduler (disabled by default in tests)
    enable_scheduler: bool = False
    scheduler_interval_seconds: int = 60

    def ensure_runtime_dirs(self) -> None:
        self.certificates_dir.mkdir(parents=True, exist_ok=True)
        self.reports_dir.mkdir(parents=True, exist_ok=True)
        self.demo_backup_restore_dir.mkdir(parents=True, exist_ok=True)

    @classmethod
    def from_env(cls, base_dir: Path | str | None = None) -> "AppConfig":
        root = Path(base_dir).resolve() if base_dir else Path(
            os.environ.get("CONSENTGUARD_BASE_DIR", Path(__file__).resolve().parent.parent)
        ).resolve()
        _load_dotenv(root / ".env")
        runtime_dir = Path(os.environ.get("CONSENTGUARD_RUNTIME_DIR", root / "backend" / "runtime")).resolve()

        return cls(
            base_dir=root,
            db_path=Path(os.environ.get("CONSENTGUARD_DB_PATH", root / "shop.db")).resolve(),
            app_log_path=Path(os.environ.get("CONSENTGUARD_APP_LOG", root / "logs" / "app.log")).resolve(),
            access_log_path=Path(os.environ.get("CONSENTGUARD_ACCESS_LOG", root / "logs" / "access.log")).resolve(),
            cache_path=Path(os.environ.get("CONSENTGUARD_CACHE_PATH", root / "data" / "cache" / "session_cache.json")).resolve(),
            analytics_dir=Path(os.environ.get("CONSENTGUARD_ANALYTICS_DIR", root / "data" / "analytics")).resolve(),
            exports_dir=Path(os.environ.get("CONSENTGUARD_EXPORTS_DIR", root / "data" / "exports")).resolve(),
            backups_dir=Path(os.environ.get("CONSENTGUARD_BACKUPS_DIR", root / "data" / "backups")).resolve(),
            certificates_dir=Path(os.environ.get("CONSENTGUARD_CERTS_DIR", runtime_dir / "certificates")).resolve(),
            reports_dir=Path(os.environ.get("CONSENTGUARD_REPORTS_DIR", runtime_dir / "reports")).resolve(),
            demo_backup_restore_dir=Path(os.environ.get("CONSENTGUARD_RESTORE_DIR", runtime_dir / "backup_snapshots")).resolve(),
            host=os.environ.get("CONSENTGUARD_HOST", "127.0.0.1"),
            port=_parse_int("CONSENTGUARD_PORT", 8000),
            allowed_origins=_parse_origins(os.environ.get("CONSENTGUARD_ALLOWED_ORIGINS")),
            max_body_bytes=_parse_int("CONSENTGUARD_MAX_BODY_BYTES", 1024 * 1024),
            bulk_export_threshold=_parse_int("CONSENTGUARD_BULK_EXPORT_THRESHOLD", 50),
            unusual_export_volume_threshold=_parse_int("CONSENTGUARD_EXPORT_VOLUME_THRESHOLD", 200),
            repeated_access_threshold=_parse_int("CONSENTGUARD_REPEATED_ACCESS_THRESHOLD", 5),
            repeated_access_window_minutes=_parse_int("CONSENTGUARD_REPEATED_ACCESS_WINDOW_MIN", 10),
            api_key=os.environ.get("CONSENTGUARD_API_KEY", ""),
            enforce_minor_marketing_block=_parse_bool("CONSENTGUARD_BLOCK_MINOR_MARKETING", True),
            consent_version=os.environ.get("CONSENTGUARD_CONSENT_VERSION", "v1.0"),
            enable_scheduler=_parse_bool("CONSENTGUARD_ENABLE_SCHEDULER", False),
            scheduler_interval_seconds=_parse_int("CONSENTGUARD_SCHEDULER_INTERVAL_SEC", 60),
        )
