import DataTable from "../DataTable.jsx";
import { useExtensionData, tableFromBindings, columnFromBinding } from "../../lib/useExtensionData.js";

function defaultRender(value) {
  if (value === null || value === undefined) return "";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (/^\d{4}-\d{2}-\d{2}/.test(String(value))) {
    const d = new Date(value);
    if (!Number.isNaN(d.getTime())) return d.toLocaleDateString();
  }
  return String(value);
}

// Wraps the existing, already-tested DataTable component — a ui_spec's
// "DataTable" entries are just {bindings, props: {title}} JSON, so the
// column definitions (with real render functions) are built here in code
// rather than trying to serialize functions into the spec itself.
export default function SpecDataTable({ bindings, props }) {
  const table = tableFromBindings(bindings);
  const { rows, loading, error } = useExtensionData(table);
  const columns = (bindings || []).map((b) => {
    const key = columnFromBinding(b);
    return { key, header: key.replace(/_/g, " "), render: (row) => defaultRender(row[key]) };
  });

  if (error) return <div className="empty-state">Couldn't load {table}: {error}</div>;
  if (loading) return <div className="empty-state">Loading…</div>;

  return (
    <div className="panel">
      {props?.title && <h3>{props.title}</h3>}
      <DataTable columns={columns} rows={rows} />
    </div>
  );
}
