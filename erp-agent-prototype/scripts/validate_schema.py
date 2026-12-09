#!/usr/bin/env python3
"""
Validate an agent's output JSON against its schema before opening a PR.

Usage:
    python scripts/validate_schema.py <path_to_output.json> <agent_name>

    agent_name is one of:
        orchestrator, context, planner, composer, compiler, validator

Example:
    python scripts/validate_schema.py fixtures/change_plan.sample.json planner

This resolves $ref against shared_defs.schema.json and, where an agent's
schema references another agent's output (e.g. composer's input references
planner's output), against that agent's schema file too. All schema files
must live in docs/schemas/ next to this script's parent repo root.
"""

import json
import sys
from pathlib import Path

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
except ImportError:
    print("Missing dependency. Install with:")
    print("  pip install jsonschema --break-system-packages")
    sys.exit(1)

REPO_ROOT = Path(__file__).resolve().parent.parent
SCHEMA_DIR = REPO_ROOT / "docs" / "schemas"

AGENT_SCHEMA_FILES = {
    "orchestrator": "orchestrator.schema.json",
    "context": "context.schema.json",
    "planner": "planner.schema.json",
    "composer": "composer.schema.json",
    "compiler": "compiler.schema.json",
    "validator": "validator.schema.json",
    "conflict_resolver": "conflict_resolver.schema.json",
}


def load_all_schemas():
    """Load every schema file in docs/schemas/ into a store keyed by $id,
    so $ref across files (e.g. 'shared_defs#/...', 'planner#/output') can
    resolve."""
    store = {}
    for path in SCHEMA_DIR.glob("*.schema.json"):
        with open(path) as f:
            doc = json.load(f)
        schema_id = doc.get("$id", path.stem)
        store[schema_id] = doc
    return store


def main():
    if len(sys.argv) != 3:
        print(__doc__)
        sys.exit(1)

    output_path = Path(sys.argv[1])
    agent_name = sys.argv[2]

    if agent_name not in AGENT_SCHEMA_FILES:
        print(f"Unknown agent '{agent_name}'. Choose from: {list(AGENT_SCHEMA_FILES)}")
        sys.exit(1)

    if not output_path.exists():
        print(f"File not found: {output_path}")
        sys.exit(1)

    with open(output_path) as f:
        instance = json.load(f)

    store = load_all_schemas()
    schema_doc = store[agent_name]

    # agent schema files have {"input": {...}, "output": {...}} —
    # validate against "output" by default, since that's what you're
    # checking before a PR (your agent's produced result).
    if "output" not in schema_doc:
        print(f"Schema for '{agent_name}' has no 'output' section — check the schema file.")
        sys.exit(1)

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

    errors = sorted(validator.iter_errors(instance), key=lambda e: e.path)

    if not errors:
        print(f"PASS — {output_path} validates against {agent_name}'s output schema.")
        sys.exit(0)

    print(f"FAIL — {len(errors)} error(s) validating {output_path} against {agent_name}'s output schema:\n")
    for e in errors:
        loc = " -> ".join(str(p) for p in e.path) or "(root)"
        print(f"  at {loc}: {e.message}")
    sys.exit(1)


if __name__ == "__main__":
    main()
