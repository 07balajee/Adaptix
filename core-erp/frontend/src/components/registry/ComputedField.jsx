// Deliberately inert: a ui_spec ComputedField's props.function_ref points at
// a tenant_logic_overrides row (or a core function), but nothing in this
// codebase executes tenant-authored override code — running arbitrary
// tenant-supplied code safely is its own sandboxing decision, not part of
// this build. Renders the label only, so it's visibly a placeholder rather
// than silently wrong.
export default function ComputedField({ props }) {
  return (
    <div className="panel">
      <h3>{props?.label || "Computed field"}</h3>
      <div className="empty-state">— (not evaluated: {props?.function_ref || "no function_ref"})</div>
    </div>
  );
}
