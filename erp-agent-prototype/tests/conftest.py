"""
tests/conftest.py
-----------------
Shared pytest fixtures and helpers.

- DB_AVAILABLE: True only if DATABASE_URL connects successfully.
  Tests that need the DB are skipped automatically if unavailable.
- SANDBOX_AVAILABLE: Same for SANDBOX_DATABASE_URL.
- fixture: sample JSON payloads loaded from fixtures/ directory.
"""

import json
import os
from pathlib import Path

import pytest
from dotenv import load_dotenv

load_dotenv()

_REPO = Path(__file__).resolve().parent.parent
_FIXTURES = _REPO / "fixtures"


# ---------------------------------------------------------------------------
# Helper: load a fixture file
# ---------------------------------------------------------------------------
def load_fixture(name: str) -> dict:
    path = _FIXTURES / name
    with open(path, encoding="utf-8") as f:
        return json.load(f)


# ---------------------------------------------------------------------------
# DB availability markers
# ---------------------------------------------------------------------------
def _can_connect(url: str) -> bool:
    if not url:
        return False
    try:
        import psycopg2
        conn = psycopg2.connect(url)
        conn.close()
        return True
    except Exception:
        return False


_DB_URL = os.getenv("DATABASE_URL", "")
_SB_URL = os.getenv("SANDBOX_DATABASE_URL", "")

DB_AVAILABLE = _can_connect(_DB_URL)
SANDBOX_AVAILABLE = _can_connect(_SB_URL)

requires_db = pytest.mark.skipif(
    not DB_AVAILABLE,
    reason="DATABASE_URL not reachable — skipping DB tests"
)
requires_sandbox = pytest.mark.skipif(
    not SANDBOX_AVAILABLE,
    reason="SANDBOX_DATABASE_URL not reachable — skipping sandbox tests"
)


# ---------------------------------------------------------------------------
# Fixtures: pre-loaded sample payloads
# ---------------------------------------------------------------------------
@pytest.fixture(scope="session")
def context_report_sample():
    return load_fixture("context_report.sample.json")


@pytest.fixture(scope="session")
def change_plan_sample():
    return load_fixture("change_plan.sample.json")


@pytest.fixture(scope="session")
def ordered_changeset_sample():
    return load_fixture("ordered_changeset.sample.json")


@pytest.fixture(scope="session")
def generated_artifacts_sample():
    return load_fixture("generated_artifacts.sample.json")


@pytest.fixture(scope="session")
def validation_report_sample():
    return load_fixture("validation_report.sample.json")


@pytest.fixture(scope="session")
def conflict_resolver_sample():
    return load_fixture("conflict_resolver.sample.json")


@pytest.fixture(scope="session")
def component_registry():
    path = _REPO / "registries" / "component_registry.json"
    with open(path, encoding="utf-8") as f:
        return json.load(f)
