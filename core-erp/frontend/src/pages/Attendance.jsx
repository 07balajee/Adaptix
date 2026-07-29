import { useEffect, useState } from "react";
import { useAuth } from "../context/AuthContext.jsx";
import { api } from "../lib/api.js";
import DataTable from "../components/DataTable.jsx";
import Badge from "../components/Badge.jsx";

const STATUS_TONE = { present: "success", absent: "danger", late: "warning" };

function StudentAttendance() {
  const [data, setData] = useState(null);

  useEffect(() => {
    api("/attendance/me").then(setData).catch(() => setData({ records: [], summary: [] }));
  }, []);

  if (!data) return <div className="spinner" />;

  return (
    <>
      <div className="stat-grid">
        {data.summary.map((s) => (
          <div className="stat-card" key={s.code}>
            <div className="label" style={{ fontWeight: 700, color: "var(--text)" }}>{s.code} — {s.course_name}</div>
            <div className="value" style={{ marginTop: 6 }}>{s.percent}%</div>
            <div className="progress-bar"><span style={{ width: `${s.percent}%` }} /></div>
          </div>
        ))}
      </div>
      <div className="panel">
        <h3>Attendance history</h3>
        <DataTable
          columns={[
            { key: "date", header: "Date", render: (r) => new Date(r.date).toLocaleDateString() },
            { key: "code", header: "Course" },
            { key: "status", header: "Status", render: (r) => <Badge tone={STATUS_TONE[r.status]}>{r.status}</Badge> },
          ]}
          rows={data.records}
          emptyText="No attendance recorded yet."
        />
      </div>
    </>
  );
}

function FacultyAttendance() {
  const [courses, setCourses] = useState(null);
  const [courseId, setCourseId] = useState("");
  const [data, setData] = useState(null);
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [saving, setSaving] = useState(null);

  useEffect(() => {
    api("/courses/mine").then((rows) => {
      setCourses(rows);
      if (rows[0]) setCourseId(rows[0].id);
    });
  }, []);

  useEffect(() => {
    if (!courseId) return;
    setData(null);
    api(`/attendance/course/${courseId}`).then(setData);
  }, [courseId]);

  async function mark(studentId, status) {
    setSaving(studentId);
    try {
      await api("/attendance", { method: "POST", body: { studentId, courseId, date, status } });
      const fresh = await api(`/attendance/course/${courseId}`);
      setData(fresh);
    } finally {
      setSaving(null);
    }
  }

  function todaysStatus(studentId) {
    const rec = data?.records.find((r) => r.student_id === studentId && r.date.slice(0, 10) === date);
    return rec?.status || null;
  }

  return (
    <>
      <div className="inline-form">
        <div className="field">
          <label>Course</label>
          <select value={courseId} onChange={(e) => setCourseId(e.target.value)}>
            {(courses || []).map((c) => <option key={c.id} value={c.id}>{c.code} — {c.name}</option>)}
          </select>
        </div>
        <div className="field">
          <label>Date</label>
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
      </div>

      <div className="panel">
        <h3>Mark attendance</h3>
        {!data && <div className="spinner" />}
        {data && (
          <DataTable
            columns={[
              { key: "roll_number", header: "Roll No." },
              { key: "full_name", header: "Name" },
              {
                key: "actions",
                header: "Status for " + date,
                render: (s) => (
                  <div style={{ display: "flex", gap: 6 }}>
                    {["present", "late", "absent"].map((st) => (
                      <button
                        key={st}
                        className="btn-ghost"
                        disabled={saving === s.id}
                        style={todaysStatus(s.id) === st ? { background: "var(--accent-soft)", borderColor: "var(--accent)", color: "var(--accent)" } : {}}
                        onClick={() => mark(s.id, st)}
                      >
                        {st}
                      </button>
                    ))}
                  </div>
                ),
              },
            ]}
            rows={data.roster}
            emptyText="No students enrolled in this course."
          />
        )}
      </div>

      <div className="panel">
        <h3>Recent records</h3>
        {data && (
          <DataTable
            columns={[
              { key: "date", header: "Date", render: (r) => new Date(r.date).toLocaleDateString() },
              { key: "roll_number", header: "Roll No." },
              { key: "status", header: "Status", render: (r) => <Badge tone={STATUS_TONE[r.status]}>{r.status}</Badge> },
            ]}
            rows={data.records.slice(0, 15)}
            emptyText="No attendance recorded yet."
          />
        )}
      </div>
    </>
  );
}

export default function Attendance() {
  const { user } = useAuth();
  return (
    <div>
      <div className="page-head">
        <div>
          <h1>Attendance</h1>
          <p>{user.role === "student" ? "Your attendance across every enrolled course." : "Mark and review attendance for the courses you teach."}</p>
        </div>
      </div>
      {user.role === "student" ? <StudentAttendance /> : <FacultyAttendance />}
    </div>
  );
}
