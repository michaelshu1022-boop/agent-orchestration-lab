"""SQLite state and Checkpoint persistence for Persistent Execution Lab.

Stores full ``PersistentRunState`` snapshots and point-in-time
``CheckpointSnapshot`` records so long-running agent sessions survive restarts,
faults, and explicit rollback/restore operations.
"""

from __future__ import annotations

import os
import sqlite3
from pathlib import Path

from app.persistent.schemas import CheckpointSnapshot, PersistentRunState

DEFAULT_DB_PATH = Path(__file__).resolve().parents[2] / "data" / "persistent_lab.db"


def resolve_db_path(explicit_path: str | Path | None = None) -> Path:
    """Resolve SQLite database path from explicit argument or ``PERSISTENT_DB_PATH``."""
    if explicit_path is not None:
        return Path(explicit_path)
    env_path = os.getenv("PERSISTENT_DB_PATH", "").strip()
    if env_path:
        return Path(env_path)
    return DEFAULT_DB_PATH


class PersistentSQLiteStore:
    """Lightweight SQLite store for ``persistent_runs`` and ``persistent_checkpoints``."""

    def __init__(self, db_path: str | Path | None = None) -> None:
        self.db_path = resolve_db_path(db_path)
        self.init_db()

    def _connect(self) -> sqlite3.Connection:
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        conn = sqlite3.connect(str(self.db_path), timeout=10.0)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys = ON;")
        return conn

    def init_db(self) -> None:
        """Create tables and indexes idempotently."""
        with self._connect() as conn:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS persistent_runs (
                    run_id TEXT PRIMARY KEY,
                    status TEXT NOT NULL,
                    goal TEXT NOT NULL,
                    iteration INTEGER NOT NULL,
                    tokens_used INTEGER NOT NULL,
                    elapsed_ms INTEGER NOT NULL,
                    state_json TEXT NOT NULL,
                    created_at REAL NOT NULL,
                    updated_at REAL NOT NULL
                );

                CREATE INDEX IF NOT EXISTS idx_persistent_runs_updated
                    ON persistent_runs (updated_at DESC);

                CREATE TABLE IF NOT EXISTS persistent_checkpoints (
                    checkpoint_id TEXT PRIMARY KEY,
                    run_id TEXT NOT NULL,
                    iteration INTEGER NOT NULL,
                    stage TEXT NOT NULL,
                    reason TEXT NOT NULL,
                    snapshot_json TEXT NOT NULL,
                    full_state_json TEXT NOT NULL,
                    created_at REAL NOT NULL,
                    FOREIGN KEY (run_id) REFERENCES persistent_runs (run_id)
                        ON DELETE CASCADE
                );

                CREATE INDEX IF NOT EXISTS idx_persistent_checkpoints_run
                    ON persistent_checkpoints (run_id, created_at ASC);
                """
            )

    def save_run(self, state: PersistentRunState) -> None:
        """Insert or update a ``PersistentRunState`` record."""
        state_json = state.model_dump_json()
        with self._connect() as conn:
            conn.execute(
                """
                INSERT INTO persistent_runs (
                    run_id, status, goal, iteration, tokens_used,
                    elapsed_ms, state_json, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(run_id) DO UPDATE SET
                    status = excluded.status,
                    goal = excluded.goal,
                    iteration = excluded.iteration,
                    tokens_used = excluded.tokens_used,
                    elapsed_ms = excluded.elapsed_ms,
                    state_json = excluded.state_json,
                    updated_at = excluded.updated_at
                """,
                (
                    state.run_id,
                    state.status,
                    state.config.goal,
                    state.iteration,
                    state.tokens_used,
                    state.elapsed_ms,
                    state_json,
                    state.created_at,
                    state.updated_at,
                ),
            )

    def get_run(self, run_id: str) -> PersistentRunState | None:
        """Load a persisted run by ``run_id``."""
        with self._connect() as conn:
            row = conn.execute(
                "SELECT state_json FROM persistent_runs WHERE run_id = ?",
                (run_id,),
            ).fetchone()
        if row is None:
            return None
        return PersistentRunState.model_validate_json(row["state_json"])

    def list_runs(self, limit: int = 30) -> list[PersistentRunState]:
        """List recent persistent runs ordered by most recently updated."""
        with self._connect() as conn:
            rows = conn.execute(
                """
                SELECT state_json FROM persistent_runs
                ORDER BY updated_at DESC
                LIMIT ?
                """,
                (limit,),
            ).fetchall()
        return [PersistentRunState.model_validate_json(r["state_json"]) for r in rows]

    def save_checkpoint(
        self,
        snapshot: CheckpointSnapshot,
        state: PersistentRunState,
    ) -> None:
        """Persist a Checkpoint summary + full restorable ``PersistentRunState``."""
        # Ensure parent run row exists before inserting checkpoint
        self.save_run(state)
        snapshot_json = snapshot.model_dump_json()
        full_state_json = state.model_dump_json()
        with self._connect() as conn:
            conn.execute(
                """
                INSERT OR REPLACE INTO persistent_checkpoints (
                    checkpoint_id, run_id, iteration, stage, reason,
                    snapshot_json, full_state_json, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    snapshot.checkpoint_id,
                    snapshot.run_id,
                    snapshot.iteration,
                    snapshot.stage,
                    snapshot.reason,
                    snapshot_json,
                    full_state_json,
                    snapshot.created_at,
                ),
            )

    def list_checkpoints(self, run_id: str) -> list[CheckpointSnapshot]:
        """Return all persisted Checkpoints for ``run_id`` in chronological order."""
        with self._connect() as conn:
            rows = conn.execute(
                """
                SELECT snapshot_json FROM persistent_checkpoints
                WHERE run_id = ?
                ORDER BY created_at ASC
                """,
                (run_id,),
            ).fetchall()
        return [CheckpointSnapshot.model_validate_json(r["snapshot_json"]) for r in rows]

    def get_checkpoint(
        self,
        checkpoint_id: str,
    ) -> tuple[CheckpointSnapshot, PersistentRunState] | None:
        """Retrieve a Checkpoint summary and its full restorable ``PersistentRunState``."""
        with self._connect() as conn:
            row = conn.execute(
                """
                SELECT snapshot_json, full_state_json
                FROM persistent_checkpoints
                WHERE checkpoint_id = ?
                """,
                (checkpoint_id,),
            ).fetchone()
        if row is None:
            return None
        snapshot = CheckpointSnapshot.model_validate_json(row["snapshot_json"])
        restored_state = PersistentRunState.model_validate_json(row["full_state_json"])
        return snapshot, restored_state


def get_persistent_store(db_path: str | Path | None = None) -> PersistentSQLiteStore:
    """Create a ``PersistentSQLiteStore`` bound to the resolved SQLite path."""
    return PersistentSQLiteStore(db_path=db_path)
