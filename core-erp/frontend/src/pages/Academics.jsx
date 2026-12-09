import { useEffect, useMemo, useState } from "react";
import { useAuth } from "../context/AuthContext.jsx";
import { api } from "../lib/api.js";
import DataTable from "../components/DataTable.jsx";
import Badge from "../components/Badge.jsx";
import StatCard from "../components/StatCard.jsx";
import { IconAcademics, IconStudents } from "../components/icons.jsx";

export default function Academics() {
  const { user } = useAuth();
  const [tab, setTab] = useState("catalog");
  const [catalog, setCatalog] = useState(null);
  const [mine, setMine] = useState(null);
  const [roster, setRoster] = useState(null);
  const [rosterCourse, setRosterCourse] = useState(null);
  const [deptFilter, setDeptFilter] = useState("all");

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

  const departments = useMemo(() => Array.from(new Set((catalog || []).map((c) => c.department))).sort(), [catalog]);
  const totalCredits = useMemo(() => (catalog || []).reduce((s, c) => s + Number(c.credits), 0), [catalog]);
  const unassigned = useMemo(() => (catalog || []).filter((c) => !c.faculty_name).length, [catalog]);
  const visibleCatalog = catalog && deptFilter !== "all" ? catalog.filter((c) => c.department === deptFilter) : catalog;

  const myTotalStudents = useMemo(() => (mine || []).reduce((s, c) => s + Number(c.enrolled_count || 0), 0), [mine]);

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
        <>
          {catalog && (
            <div className="stat-grid">
              <StatCard tone="sapphire" icon={IconAcademics} label="Total courses" value={catalog.length} />
              <StatCard tone="indigo" icon={IconAcademics} label="Departments" value={departments.length} />
              <StatCard tone="emerald" icon={IconAcademics} label="Total credits" value={totalCredits} />
              <StatCard tone={unassigned > 0 ? "gold" : "violet"} icon={IconAcademics} label="Without faculty" value={unassigned} />
            </div>
          )}
          <div className="panel">
            <div className="panel-title-row"><h3>All courses</h3>{catalog && <span className="panel-count">{visibleCatalog.length} shown</span>}</div>
            {!catalog && <div className="spinner" />}
            {catalog && (
              <>
                <div className="inline-form">
                  <div className="field">
                    <label>Department</label>
                    <select value={deptFilter} onChange={(e) => setDeptFilter(e.target.value)}>
                      <option value="all">All departments</option>
                      {departments.map((d) => <option key={d} value={d}>{d}</option>)}
                    </select>
                  </div>
                </div>
                <DataTable
                  columns={[
                    { key: "code", header: "Code" },
                    { key: "name", header: "Course" },
                    { key: "department", header: "Department" },
                    { key: "credits", header: "Credits" },
                    { key: "faculty_name", header: "Faculty", render: (r) => r.faculty_name || <Badge tone="warning">Unassigned</Badge> },
                  ]}
                  rows={visibleCatalog}
                  emptyText="No courses in this department."
                />
              </>
            )}
          </div>
        </>
      )}

      {tab === "mine" && (
        <>
          {mine && user.role === "faculty" && (
            <div className="stat-grid">
              <StatCard tone="sapphire" icon={IconAcademics} label="Courses I teach" value={mine.length} />
              <StatCard tone="indigo" icon={IconStudents} label="Students across courses" value={myTotalStudents} />
              <StatCard tone="emerald" icon={IconAcademics} label="Avg. class size" value={mine.length ? Math.round(myTotalStudents / mine.length) : 0} />
            </div>
          )}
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
        </>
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
