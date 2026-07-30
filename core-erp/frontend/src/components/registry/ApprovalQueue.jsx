import { useAuth } from "../../context/AuthContext.jsx";
import { api } from "../../lib/api.js";
import { useExtensionData, tableFromBindings, columnFromBinding } from "../../lib/useExtensionData.js";

// A ui_spec ApprovalQueue is gated by props.role_required — the backend's
// role_permissions check is the real enforcement; this hides the queue from
// roles that couldn't act on it anyway, rather than showing buttons that
// would just 403.
export default function ApprovalQueue({ bindings, props }) {
  const { user } = useAuth();
  const table = tableFromBindings(bindings);
  const statusColumn = bindings?.map(columnFromBinding).find((c) => c === "status") || "status";
  const { rows, loading, error, refresh } = useExtensionData(table);

  if (props?.role_required && user.role !== props.role_required) return null;
  if (error) return <div className="empty-state">Couldn't load {table}: {error}</div>;
  if (loading) return <div className="empty-state">Loading…</div>;

  const pending = rows.filter((r) => r[statusColumn] === "pending");

  async function act(id, next) {
    await api(`/ext/${table}/${id}`, { method: "PATCH", body: { [statusColumn]: next } });
    refresh();
  }

  return (
    <div className="panel">
      <h3>Approval queue</h3>
      {pending.length === 0 && <div className="empty-state">Nothing pending.</div>}
      {pending.map((row) => (
        <div className="approval-row" key={row.id}>
          <span>
            {bindings
              .map(columnFromBinding)
              .filter((c) => c !== statusColumn)
              .map((c) => `${c.replace(/_/g, " ")}: ${row[c]}`)
              .join(" · ")}
          </span>
          <span className="approval-actions">
            <button className="btn-approve" onClick={() => act(row.id, "verified")}>Approve</button>
            <button className="btn-reject" onClick={() => act(row.id, "rejected")}>Reject</button>
          </span>
        </div>
      ))}
    </div>
  );
}
