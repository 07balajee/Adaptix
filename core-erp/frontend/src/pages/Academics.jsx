import { useEffect, useState } from "react";
import { useAuth } from "../context/AuthContext.jsx";
import { api } from "../lib/api.js";
import DataTable from "../components/DataTable.jsx";
import Badge from "../components/Badge.jsx";

export default function Academics() {
  const { user } = useAuth();
  const [tab, setTab] = useState("catalog");
  const [catalog, setCatalog] = useState(null);
  const [mine, setMine] = useState(null);
  const [roster, setRoster] = useState(null);
  const [rosterCourse, setRosterCourse] = useState(null);

  useEffect(() => {
    if (tab === "catalog" && catalog === null) api("/courses").then(setCatalog).catch(() => setCatalog([]));
    if (tab === "mine" && mine === null) api("/courses/mine").then(setMine).catch(() => setMine([]));
  }, [tab, catalog, mine]);

  async function viewRoster(course) {
    setRosterCourse(course);
    setRoster(null);
    const data = await api(`/courses/${course.id}/roster`).catch(() => []);
    setRoster(data);
  }

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>Academics</h1>
          <p>Course catalog, enrollments, and class rosters.</p>
        </div>
      </div>

      <div className="tabs">
        <button className={`tab-btn ${tab === "catalog" ? "active" : ""}`} onClick={() => setTab("catalog")}>Course Catalog</button>
        <button className={`tab-btn ${tab === "mine" ? "active" : ""}`} onClick={() => setTab("mine")}>{user.role === "student" ? "My Enrollments" : "My Courses"}</button>
      </div>

      {tab === "catalog" && (
        <div className="panel">
          <h3>All courses</h3>
          {!catalog && <div className="spinner" />}
          {catalog && (
            <DataTable
              columns={[
                { key: "code", header: "Code" },
                { key: "name", header: "Course" },
                { key: "department", header: "Department" },
                { key: "credits", header: "Credits" },
                { key: "faculty_name", header: "Faculty", render: (r) => r.faculty_name || "—" },
              ]}
              rows={catalog}
            />
          )}
        </div>
      )}

      {tab === "mine" && (
        <div className="panel">
          <h3>{user.role === "student" ? "Courses I'm enrolled in" : "Courses I teach"}</h3>
          {!mine && <div className="spinner" />}
          {mine && user.role === "student" && (
            <DataTable
              columns={[
                { key: "code", header: "Code" },
                { key: "name", header: "Course" },
                { key: "credits", header: "Credits" },
                { key: "semester", header: "Semester" },
              ]}
              rows={mine}
              emptyText="Not enrolled in any courses yet."
            />
          )}
          {mine && user.role === "faculty" && (
            <DataTable
              columns={[
                { key: "code", header: "Code" },
                { key: "name", header: "Course" },
                { key: "enrolled_count", header: "Students", render: (r) => <Badge tone="neutral">{r.enrolled_count}</Badge> },
                { key: "actions", header: "", render: (r) => <button className="btn-ghost" onClick={() => viewRoster(r)}>View roster</button> },
              ]}
              rows={mine}
              emptyText="You are not assigned to any courses yet."
            />
          )}
        </div>
      )}

      {rosterCourse && (
        <div className="panel">
          <h3>Roster — {rosterCourse.code} {rosterCourse.name}</h3>
          {!roster && <div className="spinner" />}
          {roster && (
            <DataTable
              columns={[
                { key: "roll_number", header: "Roll No." },
                { key: "full_name", header: "Name" },
                { key: "semester", header: "Semester" },
              ]}
              rows={roster}
              emptyText="No students enrolled in this course."
            />
          )}
        </div>
      )}
    </div>
  );
}
