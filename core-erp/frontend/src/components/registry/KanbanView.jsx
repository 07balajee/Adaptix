import { useExtensionData, tableFromBindings, columnFromBinding } from "../../lib/useExtensionData.js";

export default function KanbanView({ bindings, props }) {
  const table = tableFromBindings(bindings);
  const statusColumn = props?.status_field || bindings?.map(columnFromBinding).find((c) => c === "status") || "status";
  const { rows, loading, error } = useExtensionData(table);

  if (error) return <div className="empty-state">Couldn't load {table}: {error}</div>;
  if (loading) return <div className="empty-state">Loading…</div>;

  const columns = [...new Set(rows.map((r) => r[statusColumn] ?? "—"))];
  const otherFields = (bindings || []).map(columnFromBinding).filter((c) => c !== statusColumn);

  return (
    <div className="panel">
      {props?.title && <h3>{props.title}</h3>}
      <div className="kanban-board">
        {columns.map((status) => (
          <div className="kanban-column" key={status}>
            <h4>{status}</h4>
            {rows
              .filter((r) => (r[statusColumn] ?? "—") === status)
              .map((r) => (
                <div className="kanban-card" key={r.id}>
                  {otherFields.map((f) => `${f.replace(/_/g, " ")}: ${r[f]}`).join(" · ")}
                </div>
              ))}
          </div>
        ))}
      </div>
    </div>
  );
}
