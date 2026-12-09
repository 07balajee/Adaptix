"""
agents/shared/schema_validator.py
----------------------------------
Programmatic interface to the JSON Schema validation logic from
scripts/validate_schema.py. Call validate_output() from test code or
agent code without shelling out.

Usage:
    from agents.shared.schema_validator import validate_output, SchemaError

    errors = validate_output(my_dict, "planner")
    if errors:
        raise SchemaError(errors)
"""

import json
from pathlib import Path
from typing import Any

try:
    import jsonschema
    from jsonschema import Draft7Validator
    try:
        from referencing import Registry, Resource
        from referencing.jsonschema import DRAFT7
        _HAVE_REFERENCING = True
    except ImportError:
        from jsonschema import RefResolver
        _HAVE_REFERENCING = False
except ImportError as exc:
    raise ImportError(
        "jsonschema is required. Run: pip install jsonschema"
    ) from exc

_REPO_ROOT = Path(__file__).resolve().parent.parent.parent
_SCHEMA_DIR = _REPO_ROOT / "docs" / "schemas"

_AGENT_NAMES = {
    "orchestrator", "context", "planner", "composer", "compiler", "validator",
    "conflict_resolver",
}


class SchemaError(Exception):
    """Raised when an agent output fails schema validation."""

    def __init__(self, errors: list[str]):
        self.errors = errors
        super().__init__("\n".join(errors))


def _load_all_schemas() -> dict[str, Any]:
    """Load every *.schema.json file in docs/schemas/ keyed by $id."""
    store: dict[str, Any] = {}
    for path in _SCHEMA_DIR.glob("*.schema.json"):
        with open(path, encoding="utf-8") as f:
            doc = json.load(f)
        schema_id = doc.get("$id", path.stem)
        store[schema_id] = doc
    return store


def validate_output(instance: dict, agent_name: str) -> list[str]:
    """
    Validate *instance* against the 'output' section of *agent_name*'s schema.

    Returns a (possibly empty) list of human-readable error strings.
    An empty list means PASS.
    """
    if agent_name not in _AGENT_NAMES:
        return [f"Unknown agent '{agent_name}'. Choose from: {sorted(_AGENT_NAMES)}"]

    store = _load_all_schemas()
    schema_doc = store.get(agent_name)
    if schema_doc is None:
        return [f"Schema file for '{agent_name}' not found in {_SCHEMA_DIR}"]

    if "output" not in schema_doc:
        return [f"Schema for '{agent_name}' has no 'output' section."]

    target_schema = {**schema_doc["output"], "$id": agent_name}
    if _HAVE_REFERENCING:
        resources = [
            (schema_id, Resource.from_contents(doc, default_specification=DRAFT7))
            for schema_id, doc in store.items()
        ]
        registry = Registry().with_resources(resources)
        validator = Draft7Validator(target_schema, registry=registry)
    else:
        resolver = RefResolver.from_schema(target_schema, store=store)
        validator = Draft7Validator(target_schema, resolver=resolver)

    raw_errors = sorted(validator.iter_errors(instance), key=lambda e: e.path)
    return [
        f"at {' -> '.join(str(p) for p in e.path) or '(root)'}: {e.message}"
        for e in raw_errors
    ]


def assert_valid(instance: dict, agent_name: str) -> None:
    """Like validate_output but raises SchemaError on failure."""
    errors = validate_output(instance, agent_name)
    if errors:
        raise SchemaError(errors)
