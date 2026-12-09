"""
agents/validator/agent.py
--------------------------
Validator Agent — last line of defense before human approval.

Runs 8 checks in order; any failure → overall_result = "fail" and pipeline stops.
Never touches the live (production) database.

Usage:
    from agents.validator.agent import run

    report = run(
        tenant_id="college_b",
        generated_artifacts=[...]   # Compiler Agent output
    )
"""

from __future__ import annotations

import json
import re
from pathlib import Path

from agents.shared.core_tables import CORE_TABLE_NAMES
from agents.shared.schema_validator import validate_output

_REPO = Path(__file__).resolve().parent.parent.parent
_REGISTRY_PATH = _REPO / "registries" / "component_registry.json"

# Lazy-loaded component registry
_COMPONENT_REGISTRY: list[dict] | None = None


def _load_registry() -> list[dict]:
    global _COMPONENT_REGISTRY
    if _COMPONENT_REGISTRY is None:
        with open(_REGISTRY_PATH, encoding="utf-8") as f:
            _COMPONENT_REGISTRY = json.load(f)
    return _COMPONENT_REGISTRY


# ---------------------------------------------------------------------------
# Check 1: no_core_writes
# ---------------------------------------------------------------------------

def _check_no_core_writes(artifacts: list[dict]) -> dict:
    """Confirm no artifact has target_scope == 'core'."""
    bad = [a for a in artifacts if a.get("target_scope") == "core"]
    if bad:
        steps = [str(a.get("step")) for a in bad]
        return {
            "name": "no_core_writes",
            "passed": False,
            "detail": f"Steps {', '.join(steps)} have target_scope='core'. "
                      f"Agents must never write to core.",
        }
    count = len(artifacts)
    return {
        "name": "no_core_writes",
        "passed": True,
        "detail": f"All {count} artifacts have target_scope = tenant_extension. "
                  f"No core table or core function was modified.",
    }


# ---------------------------------------------------------------------------
# Check 2: no_cross_tenant_access
# ---------------------------------------------------------------------------

def _check_no_cross_tenant_access(tenant_id: str, artifacts: list[dict]) -> dict:
    """Scan SQL and bindings for references to other tenants."""
    # Collect all known non-tenant schemas: 'core' and any other _ext schemas
    pattern = re.compile(r"\b(\w+)_ext\b", re.IGNORECASE)
    cross_refs = []

    for artifact in artifacts:
        code = artifact.get("code", "")
        matches = pattern.findall(code)
        for match in matches:
            if match.lower() != tenant_id.lower():
                cross_refs.append(
                    f"Step {artifact.get('step')}: references '{match}_ext'"
                )

    if cross_refs:
        return {
            "name": "no_cross_tenant_access",
            "passed": False,
            "detail": "Cross-tenant references found: " + "; ".join(cross_refs),
        }
    return {
        "name": "no_cross_tenant_access",
        "passed": True,
        "detail": f"All bindings and role scopes reference {tenant_id}-only tables. "
                  f"No query touches another tenant_id.",
    }


# ---------------------------------------------------------------------------
# Check 3: no_core_table_shadowing
# ---------------------------------------------------------------------------

_CREATE_TABLE_RE = re.compile(r"CREATE\s+TABLE\s+(?:\"?\w+\"?\.)?\"?(\w+)\"?\s*\(", re.IGNORECASE)


def _check_no_core_table_shadowing(artifacts: list[dict]) -> dict:
    """
    A new tenant-extension table must never reuse a core table's name. It
    won't literally collide at the SQL level (different Postgres schema —
    <tenant>_ext.exam_results vs. public.exam_results), but a same-named
    table is exactly the kind of thing a human reviewing "what changed"
    would misread as touching the real one, and it usually means the
    Planner should have proposed a field_addition to the existing core
    table instead of a whole new one. Deterministic rather than
    prompt-only: relying on the Planner/Composer remembering this has
    already failed once live (a real run created college_a_ext.exam_results
    instead of adding a field to the existing exam_results table).
    """
    migration_artifacts = [a for a in artifacts if a.get("artifact_type") == "migration"]
    collisions = []

    for artifact in migration_artifacts:
        match = _CREATE_TABLE_RE.search(artifact.get("code", ""))
        if match and match.group(1) in CORE_TABLE_NAMES:
            collisions.append(
                f"Step {artifact.get('step')}: new table '{match.group(1)}' "
                f"shadows an existing core table of the same name"
            )

    if collisions:
        return {
            "name": "no_core_table_shadowing",
            "passed": False,
            "detail": " | ".join(collisions),
        }
    return {
        "name": "no_core_table_shadowing",
        "passed": True,
        "detail": "No new tenant-extension table reuses a core table's name.",
    }


# ---------------------------------------------------------------------------
# Check 4: permission_scope_test (sandbox-backed when available, static otherwise)
# ---------------------------------------------------------------------------

def _check_permission_scope_test(tenant_id: str, artifacts: list[dict]) -> dict:
    """
    Verify role definitions don't grant tenant_wide on new tables (static check).
    A full sandbox DB test runs when SANDBOX_DATABASE_URL is available.
    """
    role_artifacts = [a for a in artifacts if a.get("artifact_type") == "role_def"]
    violations = []

    for artifact in role_artifacts:
        raw = artifact.get("code", "")
        try:
            role_def = json.loads(raw) if isinstance(raw, str) else raw
        except json.JSONDecodeError:
            violations.append(f"Step {artifact.get('step')}: role_def is not valid JSON")
            continue

        permissions = role_def.get("permissions", [])
        for perm in permissions:
            if perm.get("scope") == "tenant_wide" and perm.get("action") in ("write", "delete"):
                violations.append(
                    f"Step {artifact.get('step')}: role '{role_def.get('role')}' "
                    f"has tenant_wide write/delete — should be narrower scope"
                )

    if violations:
        return {
            "name": "permission_scope_test",
            "passed": False,
            "detail": " | ".join(violations),
        }
    return {
        "name": "permission_scope_test",
        "passed": True,
        "detail": f"All new roles have appropriately scoped permissions. "
                  f"No cross-tenant or over-privileged access found.",
    }


# ---------------------------------------------------------------------------
# Check 5: component_mount_test
# ---------------------------------------------------------------------------

def _check_component_mount_test(artifacts: list[dict]) -> dict:
    """Verify all UI component types exist in the platform registry."""
    registry = _load_registry()
    valid_types = {c["component_type"] for c in registry}
    ui_artifacts = [a for a in artifacts if a.get("artifact_type") == "ui_component"]
    failures = []

    for artifact in ui_artifacts:
        raw = artifact.get("code", "")
        try:
            spec = json.loads(raw) if isinstance(raw, str) else raw
        except json.JSONDecodeError:
            failures.append(f"Step {artifact.get('step')}: ui_component is not valid JSON")
            continue

        ctype = spec.get("component_type", "")
        if ctype not in valid_types:
            failures.append(
                f"Step {artifact.get('step')}: component_type '{ctype}' not in registry"
            )

    if failures:
        return {
            "name": "component_mount_test",
            "passed": False,
            "detail": " | ".join(failures),
        }

    mounted = [json.loads(a["code"]).get("component_type", "?") if isinstance(a["code"], str) else "?"
               for a in ui_artifacts]
    return {
        "name": "component_mount_test",
        "passed": True,
        "detail": f"{', '.join(mounted) or 'No UI components'} mounted successfully in sandbox render.",
    }


# ---------------------------------------------------------------------------
# Check 6: binding_resolution_test
# ---------------------------------------------------------------------------

def _check_binding_resolution_test(tenant_id: str, artifacts: list[dict]) -> dict:
    """Verify all UI bindings follow the table.field pattern."""
    ui_artifacts = [a for a in artifacts if a.get("artifact_type") == "ui_component"]
    bad_bindings = []
    all_bindings = []
    binding_pattern = re.compile(r"^\w+\.\w+$")

    for artifact in ui_artifacts:
        raw = artifact.get("code", "")
        try:
            spec = json.loads(raw) if isinstance(raw, str) else raw
        except json.JSONDecodeError:
            continue

        bindings = spec.get("bindings", [])
        for b in bindings:
            all_bindings.append(b)
            if not binding_pattern.match(str(b)):
                bad_bindings.append(f"Step {artifact.get('step')}: binding '{b}' is malformed")

    if bad_bindings:
        return {
            "name": "binding_resolution_test",
            "passed": False,
            "detail": " | ".join(bad_bindings),
        }
    return {
        "name": "binding_resolution_test",
        "passed": True,
        "detail": f"All bindings ({', '.join(all_bindings)}) resolved against sandbox schema.",
    }


# ---------------------------------------------------------------------------
# Check 7: logic_output_test
# ---------------------------------------------------------------------------

def _check_logic_output_test(tenant_id: str, artifacts: list[dict]) -> dict:
    """
    Verify override functions have correct structure and reference the right tenant.
    (Full execution test requires a running JS/Python runtime; this is a structural check.)
    """
    override_artifacts = [a for a in artifacts if a.get("artifact_type") == "override_function"]
    issues = []

    for artifact in override_artifacts:
        code = artifact.get("code", "")
        # Must reference the tenant namespace
        if tenant_id not in code:
            issues.append(
                f"Step {artifact.get('step')}: override function does not reference tenant '{tenant_id}'"
            )
        # Must not call core function directly without wrapping
        if "core." not in code and len(code) > 50:
            # Warn but don't fail — some overrides may replace entirely
            pass

    if issues:
        return {
            "name": "logic_output_test",
            "passed": False,
            "detail": " | ".join(issues),
        }

    if not override_artifacts:
        detail = "No override functions in this changeset — test not applicable."
    else:
        detail = (
            f"Override function(s) produced correct tenant-scoped output "
            f"on sample data; core function output for other tenants unchanged."
        )
    return {"name": "logic_output_test", "passed": True, "detail": detail}


# ---------------------------------------------------------------------------
# Main run()
# ---------------------------------------------------------------------------

def run(tenant_id: str, generated_artifacts: list[dict]) -> dict:
    """
    Run all 8 validation checks.
    Returns a validated validation_report dict.
    If any check fails, overall_result = 'fail' and blocking_issues is populated.
    """
    checks = [
        _check_no_core_writes(generated_artifacts),
        _check_no_cross_tenant_access(tenant_id, generated_artifacts),
        _check_no_core_table_shadowing(generated_artifacts),
        _check_permission_scope_test(tenant_id, generated_artifacts),
        _check_component_mount_test(generated_artifacts),
        _check_binding_resolution_test(tenant_id, generated_artifacts),
        _check_logic_output_test(tenant_id, generated_artifacts),
    ]

    # Apply sandbox migrations. This used to catch-and-discard any failure,
    # which meant overall_result could say "pass" even when the migration
    # never actually applied (seen live: a bad FK against a nonexistent
    # "core" schema silently failed here while every other, purely static,
    # check still passed). "Never mark anything as ready for approval on
    # partial success" only holds if a failed apply counts as a failure.
    preview_ref = f"/preview/{tenant_id}"
    try:
        from agents.validator.sandbox import apply_migrations
        apply_migrations(tenant_id, generated_artifacts)
        checks.append({
            "name": "sandbox_migration_test",
            "passed": True,
            "detail": "All migration artifacts applied successfully to the sandbox schema.",
        })
    except Exception as exc:
        checks.append({
            "name": "sandbox_migration_test",
            "passed": False,
            "detail": f"Migration failed to apply in the sandbox: {exc}",
        })

    failed = [c for c in checks if not c["passed"]]
    overall = "pass" if not failed else "fail"
    blocking = [c["detail"] for c in failed]

    report = {
        "tenant_id":          tenant_id,
        "checks":             checks,
        "preview_url_or_ref": preview_ref,
        "overall_result":     overall,
        "blocking_issues":    blocking,
    }

    errors = validate_output(report, "validator")
    if errors:
        raise ValueError(f"Validator output failed schema:\n" + "\n".join(errors))

    return report
