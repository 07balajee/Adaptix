import { useEffect, useState } from "react";
import { useAuth } from "../context/AuthContext.jsx";
import { api } from "../lib/api.js";
import DataTable from "../components/DataTable.jsx";
import Badge from "../components/Badge.jsx";
import StatCard from "../components/StatCard.jsx";
import { IconAttendance, IconCheck } from "../components/icons.jsx";

const STATUS_TONE = { present: "success", absent: "danger", late: "warning" };
const LOW_ATTENDANCE_THRESHOLD = 75;

function StudentAttendance() {
  const [data, setData] = useState(null);
  const [courseFilter, setCourseFilter] = useState("all");

  useEffect(() => {
    api("/attendance/me").then(setData).catch(() => setData({ records: [], summary: [] }));
  }, []);

  if (!data) return <div className="spinner" />;

  const overallPresent = data.records.filter((r) => r.status === "present" || r.status === "late").length;
  const overallPercent = data.records.length ? Math.round((overallPresent / data.records.length) * 100) : 0;
  const lowCourses = data.summary.filter((s) => s.percent < LOW_ATTENDANCE_THRESHOLD).length;
  const presentDays = data.records.filter((r) => r.status === "present").length;
  const lateDays = data.records.filter((r) => r.status === "late").length;
  const absentDays = data.records.filter((r) => r.status === "absent").length;

  const visibleRecords = courseFilter === "all" ? data.records : data.records.filter((r) => r.code === courseFilter);

  return (
    <>
      <div className="stat-grid">
        <StatCard tone="emerald" icon={IconAttendance} label="Overall attendance" value={overallPercent} format={(v) => `${v}%`} />
        <StatCard tone="sapphire" icon={IconCheck} label="Days present" value={presentDays} />
        <StatCard tone="gold" icon={IconAttendance} label="Days late" value={lateDays} />
        <StatCard tone={lowCourses > 0 ? "ruby" : "violet"} icon={IconAttendance} label="Courses below 75%" value={lowCourses} />
      </div>

      <div className="panel">
        <div className="panel-title-row"><h3>Attendance by course</h3><span className="panel-count">{data.summary.length} courses</span></div>
        <div className="stat-grid" style={{ marginBottom: 0 }}>
          {data.summary.map((s) => (
            <div className="stat-card" key={s.code}>
              <div className="label" style={{ fontWeight: 700, color: "var(--text)" }}>{s.code} — {s.course_name}</div>
              <div className="value" style={{ marginTop: 6 }}>{s.percent}%</div>
              <div className="progress-bar"><span style={{ width: `${s.percent}%`, background: s.percent < LOW_ATTENDANCE_THRESHOLD ? "linear-gradient(90deg, #dc2626, #f59e0b)" : undefined }} /></div>
              {s.percent < LOW_ATTENDANCE_THRESHOLD && <div style={{ marginTop: 6 }}><Badge tone="danger">Below {LOW_ATTENDANCE_THRESHOLD}% minimum</Badge></div>}
            </div>
          ))}
        </div>
      </div>

      <div className="panel">
        <div className="panel-title-row">
          <h3>Attendance history</h3>
          <span className="panel-count">{absentDays} absences overall</span>
        </div>
        <div className="inline-form" style={{ marginBottom: 12 }}>
          <div className="field">
            <label>Course</label>
            <select value={courseFilter} onChange={(e) => setCourseFilter(e.target.value)}>
              <option value="all">All courses</option>
              {data.summary.map((s) => <option key={s.code} value={s.code}>{s.code} — {s.course_name}</option>)}
            </select>
          </div>
        </div>
        <DataTable
          columns={[
            { key: "date", header: "Date", render: (r) => new Date(r.date).toLocaleDateString() },
            { key: "code", header: "Course" },
            { key: "status", header: "Status", render: (r) => <Badge tone={STATUS_TONE[r.status]}>{r.status}</Badge> },
          ]}
          rows={visibleRecords}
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

  function studentPercent(studentId) {
    const own = (data?.records || []).filter((r) => r.student_id === studentId);
    if (!own.length) return null;
    const present = own.filter((r) => r.status === "present" || r.status === "late").length;
    return Math.round((present / own.length) * 100);
  }

  const markedToday = data ? data.roster.filter((s) => todaysStatus(s.id)).length : 0;
  const classAverage = data && data.records.length
    ? Math.round((data.records.filter((r) => r.status === "present" || r.status === "late").length / data.records.length) * 100)
    : null;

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

      {data && (
        <div className="stat-grid">
          <StatCard tone="sapphire" icon={IconAttendance} label="Enrolled students" value={data.roster.length} />
          <StatCard tone="emerald" icon={IconCheck} label={`Marked for ${date}`} value={markedToday} format={(v) => `${v} / ${data.roster.length}`} />
          <StatCard tone={classAverage !== null && classAverage < LOW_ATTENDANCE_THRESHOLD ? "ruby" : "gold"} icon={IconAttendance} label="Class average" value={classAverage ?? 0} format={(v) => (classAverage === null ? "—" : `${v}%`)} />
        </div>
      )}

      <div className="panel">
        <h3>Mark attendance</h3>
        {!data && <div className="spinner" />}
        {data && (
          <DataTable
            columns={[
              { key: "roll_number", header: "Roll No." },
              { key: "full_name", header: "Name" },
              {
                key: "percent", header: "Overall %",
                render: (s) => {
                  const p = studentPercent(s.id);
                  return p === null ? <span className="small-muted">—</span> : <Badge tone={p < LOW_ATTENDANCE_THRESHOLD ? "danger" : "success"}>{p}%</Badge>;
                },
              },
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
