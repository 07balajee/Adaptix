import { useEffect, useState } from "react";
import { useAuth } from "../context/AuthContext.jsx";
import { api } from "../lib/api.js";
import DataTable from "../components/DataTable.jsx";
import Badge from "../components/Badge.jsx";
import StatCard from "../components/StatCard.jsx";
import { IconExams } from "../components/icons.jsx";

function ScheduleTab() {
  const [exams, setExams] = useState(null);
  const [filter, setFilter] = useState("all");
  useEffect(() => { api("/exams").then(setExams).catch(() => setExams([])); }, []);

  if (!exams) return <div className="panel"><h3>Exam schedule</h3><div className="spinner" /></div>;

  const upcoming = exams.filter((e) => new Date(e.exam_date) >= new Date());
  const completed = exams.filter((e) => new Date(e.exam_date) < new Date());
  const byCourse = new Set(exams.map((e) => e.code)).size;
  const visible = filter === "all" ? exams : filter === "upcoming" ? upcoming : completed;

  return (
    <>
      <div className="stat-grid">
        <StatCard tone="gold" icon={IconExams} label="Total exams" value={exams.length} />
        <StatCard tone="ruby" icon={IconExams} label="Upcoming" value={upcoming.length} />
        <StatCard tone="sapphire" icon={IconExams} label="Completed" value={completed.length} />
        <StatCard tone="violet" icon={IconExams} label="Courses examined" value={byCourse} />
      </div>
      <div className="panel">
        <div className="panel-title-row"><h3>Exam schedule</h3><span className="panel-count">{visible.length} shown</span></div>
        <div className="tabs">
          <button className={`tab-btn ${filter === "all" ? "active" : ""}`} onClick={() => setFilter("all")}>All</button>
          <button className={`tab-btn ${filter === "upcoming" ? "active" : ""}`} onClick={() => setFilter("upcoming")}>Upcoming ({upcoming.length})</button>
          <button className={`tab-btn ${filter === "completed" ? "active" : ""}`} onClick={() => setFilter("completed")}>Completed ({completed.length})</button>
        </div>
        <DataTable
          columns={[
            { key: "code", header: "Course" },
            { key: "course_name", header: "Course name" },
            { key: "name", header: "Exam" },
            { key: "exam_date", header: "Date", render: (r) => new Date(r.exam_date).toLocaleDateString() },
            { key: "max_marks", header: "Max marks" },
            {
              key: "status", header: "Status",
              render: (r) => new Date(r.exam_date) < new Date()
                ? <Badge tone="neutral">Completed</Badge>
                : <Badge tone="warning">Upcoming</Badge>,
            },
          ]}
          rows={visible}
          emptyText="No exams in this view."
        />
      </div>
    </>
  );
}

function StudentResultsTab() {
  const [results, setResults] = useState(null);
  useEffect(() => { api("/exams/results/me").then(setResults).catch(() => setResults([])); }, []);

  if (!results) return <div className="panel"><h3>My results</h3><div className="spinner" /></div>;

  const avgPercent = results.length
    ? Math.round(results.reduce((s, r) => s + (Number(r.marks_obtained) / Number(r.max_marks)) * 100, 0) / results.length)
    : null;
  const best = results.slice().sort((a, b) => (b.marks_obtained / b.max_marks) - (a.marks_obtained / a.max_marks))[0];
  const belowPassing = results.filter((r) => (Number(r.marks_obtained) / Number(r.max_marks)) * 100 < 40).length;

  return (
    <>
      <div className="stat-grid">
        <StatCard tone="gold" icon={IconExams} label="Exams graded" value={results.length} />
        <StatCard tone="emerald" icon={IconExams} label="Average score" value={avgPercent ?? 0} format={(v) => (avgPercent === null ? "—" : `${v}%`)} />
        <StatCard tone="sapphire" icon={IconExams} label="Best subject" value={best ? 1 : 0} format={() => (best ? best.code : "—")} />
        <StatCard tone={belowPassing > 0 ? "ruby" : "violet"} icon={IconExams} label="Below 40%" value={belowPassing} />
      </div>
      <div className="panel">
        <h3>My results</h3>
        <DataTable
          columns={[
            { key: "code", header: "Course" },
            { key: "exam_name", header: "Exam" },
            { key: "marks_obtained", header: "Marks", render: (r) => `${r.marks_obtained} / ${r.max_marks}` },
            {
              key: "score_pct", header: "Score",
              render: (r) => {
                const pct = Math.round((Number(r.marks_obtained) / Number(r.max_marks)) * 100);
                return <div style={{ minWidth: 90 }}><div className="progress-bar"><span style={{ width: `${pct}%` }} /></div><div className="small-muted" style={{ marginTop: 3 }}>{pct}%</div></div>;
              },
            },
            { key: "grade", header: "Grade", render: (r) => <Badge tone="success">{r.grade || "—"}</Badge> },
          ]}
          rows={results}
          emptyText="No results published yet."
        />
      </div>
    </>
  );
}

function FacultyGradingTab() {
  const [exams, setExams] = useState(null);
  const [examId, setExamId] = useState("");
  const [detail, setDetail] = useState(null);
  const [drafts, setDrafts] = useState({});
  const [saving, setSaving] = useState(null);

  useEffect(() => {
    Promise.all([api("/exams"), api("/courses/mine")]).then(([allExams, myCourses]) => {
      const myCourseIds = new Set(myCourses.map((c) => c.id));
      const mine = allExams.filter((e) => myCourseIds.has(e.course_id));
      setExams(mine);
      if (mine[0]) setExamId(mine[0].id);
    });
  }, []);

  useEffect(() => {
    if (!examId) return;
    setDetail(null);
    api(`/exams/${examId}/results`).then(setDetail);
  }, [examId]);

  async function save(studentId) {
    const marksObtained = drafts[studentId]?.marks;
    const grade = drafts[studentId]?.grade;
    if (marksObtained === undefined || marksObtained === "") return;
    setSaving(studentId);
    try {
      await api(`/exams/${examId}/results`, { method: "POST", body: { studentId, marksObtained: Number(marksObtained), grade } });
      setDetail(await api(`/exams/${examId}/results`));
    } finally {
      setSaving(null);
    }
  }

  const graded = detail ? detail.roster.filter((s) => s.result).length : 0;
  const total = detail ? detail.roster.length : 0;
  const classAvg = detail && graded > 0
    ? Math.round(detail.roster.filter((s) => s.result).reduce((sum, s) => sum + (Number(s.result.marks_obtained) / Number(detail.exam.max_marks)) * 100, 0) / graded)
    : null;

  return (
    <>
      <div className="inline-form">
        <div className="field">
          <label>Exam</label>
          <select value={examId} onChange={(e) => setExamId(e.target.value)}>
            {(exams || []).map((e) => <option key={e.id} value={e.id}>{e.code} — {e.name}</option>)}
          </select>
        </div>
      </div>

      {detail && (
        <div className="stat-grid">
          <StatCard tone="sapphire" icon={IconExams} label="Enrolled" value={total} />
          <StatCard tone="emerald" icon={IconExams} label="Graded" value={graded} format={(v) => `${v} / ${total}`} />
          <StatCard tone="gold" icon={IconExams} label="Ungraded" value={total - graded} />
          <StatCard tone={classAvg !== null && classAvg < 40 ? "ruby" : "violet"} icon={IconExams} label="Class average" value={classAvg ?? 0} format={(v) => (classAvg === null ? "—" : `${v}%`)} />
        </div>
      )}

      <div className="panel">
        <div className="panel-title-row"><h3>Enter grades</h3>{detail && <span className="panel-count">max marks: {detail.exam.max_marks}</span>}</div>
        {!detail && <div className="spinner" />}
        {detail && (
          <DataTable
            columns={[
              { key: "roll_number", header: "Roll No." },
              { key: "full_name", header: "Name" },
              {
                key: "marks", header: `Marks (max ${detail.exam.max_marks})`,
                render: (s) => (
                  <input
                    type="number"
                    style={{ maxWidth: 90 }}
                    defaultValue={s.result?.marks_obtained ?? ""}
                    onChange={(e) => setDrafts((d) => ({ ...d, [s.student_id]: { ...d[s.student_id], marks: e.target.value } }))}
                  />
                ),
              },
              {
                key: "grade", header: "Grade",
                render: (s) => (
                  <input
                    type="text"
                    style={{ maxWidth: 70 }}
                    defaultValue={s.result?.grade ?? ""}
                    onChange={(e) => setDrafts((d) => ({ ...d, [s.student_id]: { ...d[s.student_id], grade: e.target.value } }))}
                  />
                ),
              },
              {
                key: "actions", header: "",
                render: (s) => <button className="btn-ghost" disabled={saving === s.student_id} onClick={() => save(s.student_id)}>Save</button>,
              },
            ]}
            rows={detail.roster}
            emptyText="No students enrolled in this course."
          />
        )}
      </div>
    </>
  );
}

export default function Examinations() {
  const { user } = useAuth();
  const [tab, setTab] = useState("schedule");

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>Examinations</h1>
          <p>Exam schedules, grade entry, and published results.</p>
        </div>
      </div>
      <div className="tabs">
        <button className={`tab-btn ${tab === "schedule" ? "active" : ""}`} onClick={() => setTab("schedule")}>Exam Schedule</button>
        <button className={`tab-btn ${tab === "results" ? "active" : ""}`} onClick={() => setTab("results")}>
          {user.role === "student" ? "My Results" : "Grades & Results"}
        </button>
      </div>
      {tab === "schedule" && <ScheduleTab />}
      {tab === "results" && (user.role === "student" ? <StudentResultsTab /> : <FacultyGradingTab />)}
    </div>
  );
}
