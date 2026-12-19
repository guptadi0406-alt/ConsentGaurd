"""Idempotent SQLite schema migrations extending shop.db safely."""
from __future__ import annotations

from typing import List

from backend.database.db import Database

REQUIRED_PRIVACY_TABLES: List[str] = [
    "consents",
    "consent_events",
    "data_lineage",
    "erasure_requests",
    "erasure_tasks",
    "erasure_certificates",
    "retention_policies",
    "retention_events",
    "access_events",
    "security_incidents",
    "incident_affected_customers",
    "privacy_audit",
]

MIGRATION_STATEMENTS: List[str] = [
    # 1. consents
    """
    CREATE TABLE IF NOT EXISTS consents (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id TEXT NOT NULL,
        purpose TEXT NOT NULL,
        data_fields_json TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('granted', 'withdrawn', 'pending')),
        granted_at TEXT,
        withdrawn_at TEXT,
        consent_version TEXT NOT NULL DEFAULT 'v1.0',
        source TEXT NOT NULL DEFAULT 'api',
        updated_at TEXT NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT,
        UNIQUE (user_id, purpose)
    )
    """,
    "CREATE INDEX IF NOT EXISTS idx_consents_user ON consents(user_id)",
    "CREATE INDEX IF NOT EXISTS idx_consents_purpose_status ON consents(purpose, status)",

    # 2. consent_events (append-only historical record)
    """
    CREATE TABLE IF NOT EXISTS consent_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        consent_id INTEGER,
        user_id TEXT NOT NULL,
        purpose TEXT NOT NULL,
        event_type TEXT NOT NULL,
        previous_status TEXT,
        new_status TEXT NOT NULL,
        actor TEXT NOT NULL,
        reason TEXT,
        consent_version TEXT NOT NULL DEFAULT 'v1.0',
        created_at TEXT NOT NULL,
        FOREIGN KEY (consent_id) REFERENCES consents(id) ON DELETE SET NULL
    )
    """,
    "CREATE INDEX IF NOT EXISTS idx_consent_events_user ON consent_events(user_id, created_at)",

    # 3. data_lineage
    """
    CREATE TABLE IF NOT EXISTS data_lineage (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id TEXT NOT NULL,
        data_field TEXT NOT NULL,
        storage_type TEXT NOT NULL,
        storage_location TEXT NOT NULL,
        record_ref TEXT NOT NULL,
        processing_purpose TEXT NOT NULL,
        retention_period TEXT,
        erasure_capability TEXT NOT NULL,
        last_scanned_at TEXT NOT NULL,
        verification_status TEXT NOT NULL DEFAULT 'discovered',
        match_method TEXT,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        UNIQUE (user_id, storage_type, storage_location, record_ref, data_field)
    )
    """,
    "CREATE INDEX IF NOT EXISTS idx_lineage_user ON data_lineage(user_id)",
    "CREATE INDEX IF NOT EXISTS idx_lineage_storage ON data_lineage(storage_type, verification_status)",

    # 4. erasure_requests
    """
    CREATE TABLE IF NOT EXISTS erasure_requests (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        status TEXT NOT NULL CHECK (
            status IN ('REQUESTED', 'PLANNED', 'EXECUTING', 'COMPLETED', 'PARTIAL_MANUAL_REVIEW', 'FAILED')
        ),
        reason TEXT,
        requested_by TEXT NOT NULL DEFAULT 'customer',
        requested_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        completed_at TEXT,
        plan_json TEXT,
        summary_json TEXT,
        verification_json TEXT
    )
    """,
    "CREATE INDEX IF NOT EXISTS idx_erasure_requests_user ON erasure_requests(user_id)",
    "CREATE INDEX IF NOT EXISTS idx_erasure_requests_status ON erasure_requests(status)",

    # 5. erasure_tasks
    """
    CREATE TABLE IF NOT EXISTS erasure_tasks (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        request_id TEXT NOT NULL,
        storage_type TEXT NOT NULL,
        storage_location TEXT NOT NULL,
        record_ref TEXT NOT NULL,
        action TEXT NOT NULL,
        status TEXT NOT NULL CHECK (
            status IN ('PENDING', 'COMPLETED', 'SKIPPED_NOT_FOUND', 'MANUAL_REVIEW', 'FAILED')
        ),
        records_matched INTEGER NOT NULL DEFAULT 0,
        records_deleted INTEGER NOT NULL DEFAULT 0,
        records_anonymised INTEGER NOT NULL DEFAULT 0,
        attempts INTEGER NOT NULL DEFAULT 0,
        error_message TEXT,
        executed_at TEXT,
        verified_at TEXT,
        detail_json TEXT,
        FOREIGN KEY (request_id) REFERENCES erasure_requests(id) ON DELETE CASCADE,
        UNIQUE (request_id, storage_type, storage_location, record_ref, action)
    )
    """,
    "CREATE INDEX IF NOT EXISTS idx_erasure_tasks_request ON erasure_tasks(request_id)",

    # 6. erasure_certificates
    """
    CREATE TABLE IF NOT EXISTS erasure_certificates (
        id TEXT PRIMARY KEY,
        request_id TEXT NOT NULL UNIQUE,
        user_id TEXT NOT NULL,
        issued_at TEXT NOT NULL,
        verification_status TEXT NOT NULL,
        integrity_hash TEXT NOT NULL,
        pdf_path TEXT,
        payload_json TEXT NOT NULL,
        FOREIGN KEY (request_id) REFERENCES erasure_requests(id) ON DELETE CASCADE
    )
    """,

    # 7. retention_policies
    """
    CREATE TABLE IF NOT EXISTS retention_policies (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL UNIQUE,
        data_category TEXT NOT NULL,
        storage_type TEXT NOT NULL,
        storage_location TEXT NOT NULL,
        retention_days INTEGER NOT NULL CHECK (retention_days >= 0),
        advance_notice_days INTEGER NOT NULL DEFAULT 7 CHECK (advance_notice_days >= 0),
        action TEXT NOT NULL CHECK (action IN ('DELETE', 'ANONYMISE', 'ARCHIVE_REVIEW', 'MANUAL_REVIEW')),
        active INTEGER NOT NULL DEFAULT 1,
        last_run_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
    )
    """,

    # 8. retention_events
    """
    CREATE TABLE IF NOT EXISTS retention_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        policy_id TEXT NOT NULL,
        event_type TEXT NOT NULL,
        target_ref TEXT,
        records_affected INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL,
        notification_state TEXT NOT NULL DEFAULT 'NOT_APPLICABLE',
        detail_json TEXT,
        created_at TEXT NOT NULL,
        FOREIGN KEY (policy_id) REFERENCES retention_policies(id) ON DELETE CASCADE
    )
    """,
    "CREATE INDEX IF NOT EXISTS idx_retention_events_policy ON retention_events(policy_id, created_at)",

    # 9. access_events
    """
    CREATE TABLE IF NOT EXISTS access_events (
        id TEXT PRIMARY KEY,
        actor_id TEXT NOT NULL,
        role TEXT NOT NULL,
        action TEXT NOT NULL,
        resource TEXT NOT NULL,
        table_name TEXT,
        records_accessed INTEGER NOT NULL DEFAULT 0,
        customer_ids_json TEXT NOT NULL DEFAULT '[]',
        exposed_fields_json TEXT NOT NULL DEFAULT '[]',
        purpose TEXT,
        outcome TEXT NOT NULL,
        http_status INTEGER NOT NULL,
        ip_address TEXT,
        created_at TEXT NOT NULL
    )
    """,
    "CREATE INDEX IF NOT EXISTS idx_access_events_actor_time ON access_events(actor_id, created_at)",
    "CREATE INDEX IF NOT EXISTS idx_access_events_resource ON access_events(resource, created_at)",

    # 10. security_incidents
    """
    CREATE TABLE IF NOT EXISTS security_incidents (
        id TEXT PRIMARY KEY,
        access_event_id TEXT,
        rule_id TEXT NOT NULL,
        rule_name TEXT NOT NULL,
        reason TEXT NOT NULL,
        severity TEXT NOT NULL CHECK (severity IN ('CRITICAL', 'HIGH', 'MEDIUM', 'LOW')),
        actor_id TEXT NOT NULL,
        status TEXT NOT NULL CHECK (
            status IN ('DETECTED', 'INVESTIGATING', 'SCOPED', 'CONTAINED', 'RESOLVED')
        ),
        exposed_fields_json TEXT NOT NULL DEFAULT '[]',
        affected_count INTEGER NOT NULL DEFAULT 0,
        evidence_json TEXT NOT NULL DEFAULT '{}',
        detected_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        resolved_at TEXT,
        FOREIGN KEY (access_event_id) REFERENCES access_events(id) ON DELETE SET NULL
    )
    """,
    "CREATE INDEX IF NOT EXISTS idx_incidents_status_severity ON security_incidents(status, severity)",
    "CREATE INDEX IF NOT EXISTS idx_incidents_detected ON security_incidents(detected_at)",

    # 11. incident_affected_customers
    """
    CREATE TABLE IF NOT EXISTS incident_affected_customers (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        incident_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        exposure_details_json TEXT NOT NULL DEFAULT '{}',
        FOREIGN KEY (incident_id) REFERENCES security_incidents(id) ON DELETE CASCADE,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        UNIQUE (incident_id, user_id)
    )
    """,
    "CREATE INDEX IF NOT EXISTS idx_incident_customers_incident ON incident_affected_customers(incident_id)",

    # 12. privacy_audit (SHA-256 hash chain)
    """
    CREATE TABLE IF NOT EXISTS privacy_audit (
        seq INTEGER PRIMARY KEY AUTOINCREMENT,
        event_id TEXT NOT NULL UNIQUE,
        event_type TEXT NOT NULL,
        actor TEXT NOT NULL,
        timestamp TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        prev_hash TEXT NOT NULL,
        curr_hash TEXT NOT NULL
    )
    """,
    "CREATE INDEX IF NOT EXISTS idx_privacy_audit_type_time ON privacy_audit(event_type, timestamp)",

    # Non-destructive indexes on original seed tables for faster lookups
    "CREATE INDEX IF NOT EXISTS idx_orders_user_id ON orders(user_id)",
    "CREATE INDEX IF NOT EXISTS idx_tickets_user_id ON tickets(user_id)",
    "CREATE INDEX IF NOT EXISTS idx_marketing_email ON marketing_list(email)",
]


def run_migrations(db: Database) -> dict:
    """Safely apply all CREATE TABLE IF NOT EXISTS / CREATE INDEX migrations."""
    with db.transaction() as conn:
        for stmt in MIGRATION_STATEMENTS:
            conn.execute(stmt)
    integrity = db.check_integrity()
    missing = [t for t in REQUIRED_PRIVACY_TABLES if t not in integrity["tables"]]
    if missing:
        raise RuntimeError(f"Migration failed; missing tables: {missing}")
    return integrity
