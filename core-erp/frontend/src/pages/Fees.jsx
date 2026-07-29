import { useEffect, useState } from "react";
import { useAuth } from "../context/AuthContext.jsx";
import { api } from "../lib/api.js";
import DataTable from "../components/DataTable.jsx";
import Badge from "../components/Badge.jsx";
import StatCard from "../components/StatCard.jsx";
import { IconFees } from "../components/icons.jsx";

function StudentFees() {
  const [invoices, setInvoices] = useState(null);
  const [paying, setPaying] = useState(null);

  const load = () => api("/fees/me").then(setInvoices);
  useEffect(() => { load(); }, []);

  async function pay(id) {
    setPaying(id);
    try {
      await api(`/fees/${id}/pay`, { method: "POST" });
      await load();
    } finally {
      setPaying(null);
    }
  }

  return (
    <div className="panel">
      <h3>My invoices</h3>
      {!invoices && <div className="spinner" />}
      {invoices && (
        <DataTable
          columns={[
            { key: "label", header: "Description" },
            { key: "amount", header: "Amount", render: (r) => `₹${Number(r.amount).toLocaleString()}` },
            { key: "due_date", header: "Due date", render: (r) => new Date(r.due_date).toLocaleDateString() },
            { key: "paid", header: "Status", render: (r) => (r.paid ? <Badge tone="success">Paid</Badge> : <Badge tone="warning">Pending</Badge>) },
            {
              key: "actions", header: "",
              render: (r) => !r.paid && <button className="btn-ghost" disabled={paying === r.id} onClick={() => pay(r.id)}>Pay now</button>,
            },
          ]}
          rows={invoices}
        />
      )}
    </div>
  );
}

function FacultyFeesOverview() {
  const [data, setData] = useState(null);
  useEffect(() => { api("/fees/overview").then(setData); }, []);

  if (!data) return <div className="spinner" />;

  return (
    <>
      <div className="stat-grid">
        <StatCard tone="emerald" icon={IconFees} label="Collected" value={Math.round(Number(data.totals.collected))} format={(v) => `₹${v.toLocaleString()}`} />
        <StatCard tone="gold" icon={IconFees} label="Pending" value={Math.round(Number(data.totals.pending))} format={(v) => `₹${v.toLocaleString()}`} />
      </div>
      <div className="panel">
        <h3>Students with dues</h3>
        <DataTable
          columns={[
            { key: "roll_number", header: "Roll No." },
            { key: "full_name", header: "Name" },
            { key: "label", header: "Invoice" },
            { key: "amount", header: "Amount", render: (r) => `₹${Number(r.amount).toLocaleString()}` },
            { key: "due_date", header: "Due date", render: (r) => new Date(r.due_date).toLocaleDateString() },
          ]}
          rows={data.pending}
          emptyText="No pending dues — everyone is paid up."
        />
      </div>
    </>
  );
}

export default function Fees() {
  const { user } = useAuth();
  return (
    <div>
      <div className="page-head">
        <div>
          <h1>Fees & Finance</h1>
          <p>{user.role === "student" ? "Your invoices and payment history." : "Institution-wide fee collection overview."}</p>
        </div>
      </div>
      {user.role === "student" ? <StudentFees /> : <FacultyFeesOverview />}
    </div>
  );
}
