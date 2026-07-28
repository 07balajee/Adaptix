"""
agents/shared/db.py
-------------------
Database connection helper.
Provides get_conn() for both the live DB (DATABASE_URL) and
the sandbox DB (SANDBOX_DATABASE_URL).

Usage:
    from agents.shared.db import get_conn, get_sandbox_conn

    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT ...")
            rows = cur.fetchall()
"""

import os
import psycopg2
import psycopg2.extras
from contextlib import contextmanager
from dotenv import load_dotenv

load_dotenv()

_DATABASE_URL = os.getenv("DATABASE_URL", "")
_SANDBOX_DATABASE_URL = os.getenv("SANDBOX_DATABASE_URL", "")


def _make_conn(url: str):
    """Open a psycopg2 connection with RealDictCursor factory."""
    if not url:
        raise RuntimeError(
            "Database URL not set. Check DATABASE_URL / SANDBOX_DATABASE_URL in .env"
        )
    return psycopg2.connect(url, cursor_factory=psycopg2.extras.RealDictCursor)


@contextmanager
def get_conn():
    """Context manager for the live (production) database connection."""
    conn = _make_conn(_DATABASE_URL)
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


@contextmanager
def get_sandbox_conn():
    """Context manager for the sandbox database connection."""
    conn = _make_conn(_SANDBOX_DATABASE_URL)
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def table_exists(conn, schema: str, table: str) -> bool:
    """Check whether a table exists in the given schema."""
    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT EXISTS (
                SELECT 1 FROM information_schema.tables
                WHERE table_schema = %s AND table_name = %s
            )
            """,
            (schema, table),
        )
        row = cur.fetchone()
        return bool(row["exists"]) if row else False


def list_tables(conn, schema: str = "public") -> list[str]:
    """Return a list of table names in the given schema."""
    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT table_name FROM information_schema.tables
            WHERE table_schema = %s
            ORDER BY table_name
            """,
            (schema,),
        )
        return [row["table_name"] for row in cur.fetchall()]


def list_columns(conn, schema: str, table: str) -> list[dict]:
    """Return column definitions for a table."""
    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT column_name, data_type, is_nullable
            FROM information_schema.columns
            WHERE table_schema = %s AND table_name = %s
            ORDER BY ordinal_position
            """,
            (schema, table),
        )
        return [dict(row) for row in cur.fetchall()]
