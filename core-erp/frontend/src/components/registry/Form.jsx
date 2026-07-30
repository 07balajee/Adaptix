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

  async function handleSubmit(e) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      await api(`/ext/${table}`, { method: "POST", body: values });
      setValues({});
      onSubmitted?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="panel">
      {props?.title && <h3>{props.title}</h3>}
      <form onSubmit={handleSubmit} className="form-grid">
        {fields.map((field) => {
          const col = tableSpec?.columns.find((c) => c.column_name === field);
          return (
            <label key={field} className="form-field">
              <span>{field.replace(/_/g, " ")}</span>
              <input
                type={inputType(col?.data_type)}
                value={values[field] ?? ""}
                onChange={(e) => setValues((v) => ({ ...v, [field]: e.target.value }))}
              />
            </label>
          );
        })}
        {error && <div className="form-error">{error}</div>}
        <button className="btn-primary" type="submit" disabled={submitting}>
          {props?.submit_action || "Submit"}
        </button>
      </form>
    </div>
  );
}
