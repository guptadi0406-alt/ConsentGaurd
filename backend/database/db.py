"""Thread-safe SQLite connection manager with FK enforcement and transactions."""
from __future__ import annotations

import sqlite3
import threading
from contextlib import contextmanager
from pathlib import Path
from typing import Any, Dict, Iterator, List, Sequence


class Database:
    """Manages SQLite connections safely across HTTP handler threads."""

    def __init__(self, db_path: Path | str) -> None:
        self.db_path = Path(db_path).resolve()
        self._write_lock = threading.RLock()
        self._conn_lock = threading.Lock()
        self._all_connections: List[sqlite3.Connection] = []
        self._local = threading.local()

    def _create_connection(self) -> sqlite3.Connection:
        conn = sqlite3.connect(str(self.db_path), timeout=15.0, check_same_thread=False)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys = ON;")
        conn.execute("PRAGMA busy_timeout = 5000;")
        try:
            conn.execute("PRAGMA journal_mode = WAL;")
        except sqlite3.OperationalError:
            pass
        with self._conn_lock:
            self._all_connections.append(conn)
        return conn

    def get_connection(self) -> sqlite3.Connection:
        conn: sqlite3.Connection | None = getattr(self._local, "conn", None)
        if conn is None:
            conn = self._create_connection()
            self._local.conn = conn
        else:
            conn.execute("PRAGMA foreign_keys = ON;")
        return conn

    def close_thread_connection(self) -> None:
        conn: sqlite3.Connection | None = getattr(self._local, "conn", None)
        if conn is not None:
            try:
                conn.close()
            finally:
                with self._conn_lock:
                    if conn in self._all_connections:
                        self._all_connections.remove(conn)
                self._local.conn = None

    def close_all(self) -> None:
        with self._conn_lock:
            conns = list(self._all_connections)
            self._all_connections.clear()
        for conn in conns:
            try:
                conn.close()
            except Exception:
                pass
        self._local.conn = None

    @contextmanager
    def transaction(self) -> Iterator[sqlite3.Connection]:
        """Serialised write transaction with automatic commit/rollback."""
        with self._write_lock:
            conn = self.get_connection()
            in_tx = conn.in_transaction
            if not in_tx:
                conn.execute("BEGIN IMMEDIATE;")
            try:
                yield conn
                if not in_tx:
                    conn.commit()
            except Exception:
                if not in_tx and conn.in_transaction:
                    conn.rollback()
                raise

    def query_all(self, sql: str, params: Sequence[Any] = ()) -> List[Dict[str, Any]]:
        conn = self.get_connection()
        rows = conn.execute(sql, params).fetchall()
        return [dict(row) for row in rows]

    def query_one(self, sql: str, params: Sequence[Any] = ()) -> Dict[str, Any] | None:
        conn = self.get_connection()
        row = conn.execute(sql, params).fetchone()
        return dict(row) if row is not None else None

    def execute(self, sql: str, params: Sequence[Any] = ()) -> int:
        with self.transaction() as conn:
            cur = conn.execute(sql, params)
            return cur.rowcount

    def execute_insert(self, sql: str, params: Sequence[Any] = ()) -> int:
        with self.transaction() as conn:
            cur = conn.execute(sql, params)
            return int(cur.lastrowid or 0)

    def check_integrity(self) -> Dict[str, Any]:
        conn = self.get_connection()
        quick = conn.execute("PRAGMA integrity_check;").fetchone()[0]
        fk_violations = [dict(r) for r in conn.execute("PRAGMA foreign_key_check;").fetchall()]
        tables = [
            r[0]
            for r in conn.execute(
                "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
            ).fetchall()
        ]
        fk_enabled = bool(conn.execute("PRAGMA foreign_keys;").fetchone()[0])
        return {
            "integrity_check": quick,
            "foreign_keys_enabled": fk_enabled,
            "foreign_key_violations": fk_violations,
            "tables": tables,
        }
