import { useState } from "react";
import { api } from "../../lib/api.js";
import { useExtensionTables, tableFromBindings, columnFromBinding } from "../../lib/useExtensionData.js";

function inputType(dataType) {
  if (!dataType) return "text";
  if (dataType.includes("int") || dataType.includes("double") || dataType.includes("numeric")) return "number";
  if (dataType === "date") return "date";
  if (dataType.includes("timestamp")) return "datetime-local";
  return "text";
}

// A ui_spec Form binds to the columns it should collect and POSTs the
// result straight to the generic extension API — the table's real column
// types (from GET /api/ext/tables) decide each input's type.
export default function Form({ bindings, props, onSubmitted }) {
  const table = tableFromBindings(bindings);
  const { tables } = useExtensionTables();
  const tableSpec = tables.find((t) => t.name === table);
  const fields = (bindings || [])
    .map(columnFromBinding)
    .filter((c) => c !== "id");

  const [values, setValues] = useState({});
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(null);

  async function handleSubmit(e) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setSuccess(null);
    try {
      await api(`/ext/${table}`, { method: "POST", body: values });
      setValues({});
      setSuccess("Record submitted successfully! ✓");
      window.dispatchEvent(new CustomEvent("adaptix:ext_updated"));
      onSubmitted?.();
      setTimeout(() => setSuccess(null), 4000);
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  function getPlaceholder(field) {
    if (field === "course_id") return "e.g. CSE101 or CSE201";
    if (field === "faculty_id") return "e.g. Dr. Priya Rao or FAC-A1";
    if (field === "feedback_text") return "Enter your detailed course feedback here...";
    return "";
  }

  return (
    <div className="panel">
      {props?.title && <h3>{props.title}</h3>}
      <form onSubmit={handleSubmit} className="form-grid">
        {fields.map((field) => {
          const col = tableSpec?.columns.find((c) => c.column_name === field);
          const isMultiline = field.includes("feedback") || field.includes("text") || field.includes("comment") || field.includes("reason");
          return (
            <label key={field} className="form-field" style={isMultiline ? { gridColumn: "1 / -1" } : {}}>
              <span>{field.replace(/_/g, " ")}</span>
              {isMultiline ? (
                <textarea
                  rows={3}
                  placeholder={getPlaceholder(field)}
                  value={values[field] ?? ""}
                  onChange={(e) => setValues((v) => ({ ...v, [field]: e.target.value }))}
                  required
                />
              ) : (
                <input
                  type={inputType(col?.data_type)}
                  placeholder={getPlaceholder(field)}
                  value={values[field] ?? ""}
                  onChange={(e) => setValues((v) => ({ ...v, [field]: e.target.value }))}
                  required
                />
              )}
            </label>
          );
        })}
        {error && <div className="form-error">{error}</div>}
        {success && <div style={{ color: "var(--emerald-bright, #10b981)", fontSize: 13, fontWeight: 600 }}>{success}</div>}
        <button className="btn-primary" type="submit" disabled={submitting}>
          {submitting ? "Submitting…" : (props?.submit_action ? props.submit_action.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()) : "Submit Feedback")}
        </button>
      </form>
    </div>
  );
}
