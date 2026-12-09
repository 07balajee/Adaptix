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
  const [filter, setFilter] = useState("all");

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

  if (!invoices) return <div className="spinner" />;

  const pending = invoices.filter((r) => !r.paid);
  const paid = invoices.filter((r) => r.paid);
  const totalPending = pending.reduce((s, r) => s + Number(r.amount), 0);
  const totalPaid = paid.reduce((s, r) => s + Number(r.amount), 0);
  const overdue = pending.filter((r) => new Date(r.due_date) < new Date());
  const nextDue = pending.slice().sort((a, b) => new Date(a.due_date) - new Date(b.due_date))[0];

  const visible = filter === "all" ? invoices : filter === "pending" ? pending : paid;

  return (
    <>
      <div className="stat-grid">
        <StatCard tone="ruby" icon={IconFees} label="Total pending" value={Math.round(totalPending)} format={(v) => `₹${v.toLocaleString()}`} />
        <StatCard tone="emerald" icon={IconFees} label="Total paid" value={Math.round(totalPaid)} format={(v) => `₹${v.toLocaleString()}`} />
        <StatCard tone={overdue.length > 0 ? "ruby" : "violet"} icon={IconFees} label="Overdue invoices" value={overdue.length} />
        <StatCard tone="gold" icon={IconFees} label="Next due" value={nextDue ? 1 : 0} format={() => (nextDue ? new Date(nextDue.due_date).toLocaleDateString() : "—")} />
      </div>
      <div className="panel">
        <div className="panel-title-row"><h3>My invoices</h3><span className="panel-count">{invoices.length} total</span></div>
        <div className="tabs">
          <button className={`tab-btn ${filter === "all" ? "active" : ""}`} onClick={() => setFilter("all")}>All</button>
          <button className={`tab-btn ${filter === "pending" ? "active" : ""}`} onClick={() => setFilter("pending")}>Pending ({pending.length})</button>
          <button className={`tab-btn ${filter === "paid" ? "active" : ""}`} onClick={() => setFilter("paid")}>Paid ({paid.length})</button>
        </div>
        <DataTable
          columns={[
            { key: "label", header: "Description" },
            { key: "amount", header: "Amount", render: (r) => `₹${Number(r.amount).toLocaleString()}` },
            { key: "due_date", header: "Due date", render: (r) => new Date(r.due_date).toLocaleDateString() },
            {
              key: "paid", header: "Status",
              render: (r) => {
                if (r.paid) return <Badge tone="success">Paid</Badge>;
                return new Date(r.due_date) < new Date() ? <Badge tone="danger">Overdue</Badge> : <Badge tone="warning">Pending</Badge>;
              },
            },
            {
              key: "actions", header: "",
              render: (r) => !r.paid && <button className="btn-ghost" disabled={paying === r.id} onClick={() => pay(r.id)}>Pay now</button>,
            },
          ]}
          rows={visible}
          emptyText="No invoices in this view."
        />
      </div>
    </>
  );
}

function FacultyFeesOverview() {
  const [data, setData] = useState(null);
  useEffect(() => { api("/fees/overview").then(setData); }, []);

  if (!data) return <div className="spinner" />;

  const collected = Number(data.totals.collected);
  const pending = Number(data.totals.pending);
  const total = collected + pending;
  const rate = total > 0 ? Math.round((collected / total) * 100) : 0;
  const overdue = data.pending.filter((r) => new Date(r.due_date) < new Date());
  const uniqueStudents = new Set(data.pending.map((r) => r.roll_number)).size;

  return (
    <>
      <div className="stat-grid">
        <StatCard tone="emerald" icon={IconFees} label="Collected" value={Math.round(collected)} format={(v) => `₹${v.toLocaleString()}`} />
        <StatCard tone="gold" icon={IconFees} label="Pending" value={Math.round(pending)} format={(v) => `₹${v.toLocaleString()}`} />
        <StatCard tone="sapphire" icon={IconFees} label="Students with dues" value={uniqueStudents} />
        <StatCard tone={overdue.length > 0 ? "ruby" : "violet"} icon={IconFees} label="Overdue invoices" value={overdue.length} />
      </div>

      <div className="panel">
        <h3>Collection rate</h3>
        <div className="breakdown-row">
          <div className="breakdown-head">
            <span className="name">₹{collected.toLocaleString()} collected of ₹{total.toLocaleString()} billed</span>
            <span className="pct">{rate}%</span>
          </div>
          <div className="progress-bar"><span style={{ width: `${rate}%` }} /></div>
        </div>
      </div>

      <div className="panel">
        <div className="panel-title-row"><h3>Students with dues</h3><span className="panel-count">{data.pending.length} invoices</span></div>
        <DataTable
          columns={[
            { key: "roll_number", header: "Roll No." },
            { key: "full_name", header: "Name" },
            { key: "label", header: "Invoice" },
            { key: "amount", header: "Amount", render: (r) => `₹${Number(r.amount).toLocaleString()}` },
            { key: "due_date", header: "Due date", render: (r) => new Date(r.due_date).toLocaleDateString() },
            {
              key: "status", header: "Status",
              render: (r) => new Date(r.due_date) < new Date() ? <Badge tone="danger">Overdue</Badge> : <Badge tone="warning">Pending</Badge>,
            },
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
