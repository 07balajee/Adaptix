import { Fragment, useEffect, useState } from "react";
import { useAuth } from "../context/AuthContext.jsx";
import { api } from "../lib/api.js";
import DataTable from "../components/DataTable.jsx";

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

      {tab === "directory" && (
        <div className="panel">
          <h3>All students</h3>
          {!students && <div className="spinner" />}
          {students && (
            <DataTable
              columns={[
                { key: "roll_number", header: "Roll No." },
                { key: "full_name", header: "Name" },
                { key: "department", header: "Department" },
                { key: "enrollment_year", header: "Year" },
                { key: "email", header: "Email" },
              ]}
              rows={students}
              emptyText="No students found."
            />
          )}
        </div>
      )}
    </div>
  );
}
