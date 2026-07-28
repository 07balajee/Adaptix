# Contributing

## Branching model

```
main                          always working, demoable state
  └─ dev                      integration branch — everyone merges here first
       ├─ agent/orchestrator  (Person A)
       ├─ agent/planner       (Person A)
       ├─ agent/composer      (Person A)
       ├─ agent/context       (Person B)
       ├─ agent/compiler      (Person B)
       ├─ agent/validator     (Person C)
       └─ software/core-platform  (Person C)
```

- `main` only ever gets updated from `dev`, and only once things are
  actually integrated and working. This is the "safe to demo" branch.
- `dev` can be broken sometimes — that's fine, it's not `main`.
- Branch prefix (`agent/...` vs `software/...`) makes ownership obvious at
  a glance. If you own more than one component, use a separate branch per
  component rather than combining them — otherwise your own components can
  collide with each other the same way two people's work could.

## Workflow

1. Branch off `dev`:
   `git checkout -b agent/planner dev`
2. Build against the schema in `docs/schemas/<your_agent>.schema.json` and
   the sample fixture(s) in `fixtures/` — don't wait for the upstream
   agent's real implementation to exist. Use the fixture as mocked input.
3. Before opening a PR into `dev`, validate your agent's actual output
   against its schema:
   `python scripts/validate_schema.py path/to/your_output.json planner`
4. Open a PR into `dev` (lightweight is fine for 3 people — this is for
   visibility, not process).
5. Periodically, merge `dev` -> `main` once the full pipeline runs
   end to end.

## The one hard rule: schemas are a shared contract

Files in `docs/schemas/` are the API contract between every agent. Because
each agent is built independently, changing a schema without telling the
other two silently breaks their branch.

- If your agent needs to change its output shape, or you find the input
  schema you're given doesn't have something you need: **flag it to the
  other two before changing the schema file**, even briefly (a message is
  enough — this doesn't need a meeting).
- When a schema does change, update the matching sample file in
  `fixtures/` in the same commit, so downstream builders immediately have
  a correct example to test against.
- Never silently add fields your schema doesn't declare, and never
  silently rely on a field not declared in the schema you were given.

## Commit messages

Not strict, but prefix with your component so `git log` across `dev` is
readable: `[planner] handle open_questions escalation path`,
`[core-platform] add component registry table`.
