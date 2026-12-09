import { Fragment, useEffect, useMemo, useState } from "react";
import { useAuth } from "../context/AuthContext.jsx";
import { api } from "../lib/api.js";
import DataTable from "../components/DataTable.jsx";
import StatCard from "../components/StatCard.jsx";
import { IconStudents } from "../components/icons.jsx";

function ProfileCard({ user }) {
  const p = user.profile || {};
  const rows =
    user.role === "student"
      ? [
          ["Full name", user.fullName],
          ["Email", user.email],
          ["Roll number", p.roll_number],
          ["Department", p.department],
          ["Enrollment year", p.enrollment_year],
          ["Phone", p.phone || "—"],
        ]
      : [
          ["Full name", user.fullName],
          ["Email", user.email],
          ["Employee code", p.employee_code],
          ["Department", p.department],
          ["Designation", p.designation],
          ["Phone", p.phone || "—"],
        ];
  return (
    <div className="panel" style={{ maxWidth: 480 }}>
      <h3>My Profile</h3>
      <div style={{ display: "grid", gridTemplateColumns: "140px 1fr", rowGap: 10, fontSize: 13.5 }}>
        {rows.map(([label, value]) => (
          <Fragment key={label}>
            <div style={{ color: "var(--text-faint)" }}>{label}</div>
            <div style={{ fontWeight: 600 }}>{value}</div>
          </Fragment>
        ))}
      </div>
    </div>
  );
}

function StudentDirectory({ students }) {
  const [q, setQ] = useState("");
  const [dept, setDept] = useState("all");

  const departments = useMemo(() => Array.from(new Set(students.map((s) => s.department))).sort(), [students]);
  const byDept = useMemo(() => {
    const m = {};
    for (const s of students) m[s.department] = (m[s.department] || 0) + 1;
    return Object.entries(m).sort((a, b) => b[1] - a[1]);
  }, [students]);
  const currentYear = new Date().getFullYear();
  const newIntake = students.filter((s) => s.enrollment_year >= currentYear - 1).length;

  const filtered = students.filter((s) => {
    if (dept !== "all" && s.department !== dept) return false;
    if (!q) return true;
    const needle = q.toLowerCase();
    return s.full_name.toLowerCase().includes(needle) || s.roll_number.toLowerCase().includes(needle) || s.email.toLowerCase().includes(needle);
  });

  return (
    <>
      <div className="stat-grid">
        <StatCard tone="indigo" icon={IconStudents} label="Total students" value={students.length} />
        <StatCard tone="sapphire" icon={IconStudents} label="Departments" value={departments.length} />
        <StatCard tone="emerald" icon={IconStudents} label="Largest department" value={byDept[0] ? 1 : 0} format={() => (byDept[0] ? `${byDept[0][0]} (${byDept[0][1]})` : "—")} />
        <StatCard tone="gold" icon={IconStudents} label="Joined last 2 years" value={newIntake} />
      </div>

      <div className="panel">
        <div className="panel-title-row"><h3>All students</h3><span className="panel-count">{filtered.length} of {students.length}</span></div>
        <div className="inline-form">
          <div className="field" style={{ flex: 1 }}>
            <label>Search</label>
            <input placeholder="Search by name, roll number, or email…" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <div className="field">
            <label>Department</label>
            <select value={dept} onChange={(e) => setDept(e.target.value)}>
              <option value="all">All departments</option>
              {departments.map((d) => <option key={d} value={d}>{d}</option>)}
            </select>
          </div>
        </div>
        <DataTable
          columns={[
            { key: "roll_number", header: "Roll No." },
            { key: "full_name", header: "Name" },
            { key: "department", header: "Department" },
            { key: "enrollment_year", header: "Year" },
            { key: "phone", header: "Phone", render: (r) => r.phone || "—" },
            { key: "email", header: "Email" },
          ]}
          rows={filtered}
          emptyText="No students match your search."
        />
      </div>
    </>
  );
}

export default function StudentRecords() {
  const { user } = useAuth();
  const [tab, setTab] = useState("profile");
  const [students, setStudents] = useState(null);

  useEffect(() => {
    if (user.role === "faculty" && tab === "directory" && students === null) {
      api("/students").then(setStudents).catch(() => setStudents([]));
    }
  }, [tab, user.role, students]);

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>Student Records</h1>
          <p>Profiles and the institution-wide student directory.</p>
        </div>
      </div>

      {user.role === "faculty" && (
        <div className="tabs">
          <button className={`tab-btn ${tab === "profile" ? "active" : ""}`} onClick={() => setTab("profile")}>My Profile</button>
          <button className={`tab-btn ${tab === "directory" ? "active" : ""}`} onClick={() => setTab("directory")}>Student Directory</button>
        </div>
      )}

      {tab === "profile" && <ProfileCard user={user} />}

      {tab === "directory" && (!students ? <div className="panel"><div className="spinner" /></div> : <StudentDirectory students={students} />)}
    </div>
  );
}
