import { useEffect, useState } from "react";
import { useAuth } from "../context/AuthContext.jsx";
import { api } from "../lib/api.js";
import DataTable from "../components/DataTable.jsx";
import Badge from "../components/Badge.jsx";

function ScheduleTab() {
  const [exams, setExams] = useState(null);
  useEffect(() => { api("/exams").then(setExams).catch(() => setExams([])); }, []);

  return (
    <div className="panel">
      <h3>Exam schedule</h3>
      {!exams && <div className="spinner" />}
      {exams && (
        <DataTable
          columns={[
            { key: "code", header: "Course" },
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
          rows={exams}
        />
      )}
    </div>
  );
}

function StudentResultsTab() {
  const [results, setResults] = useState(null);
  useEffect(() => { api("/exams/results/me").then(setResults).catch(() => setResults([])); }, []);

  return (
    <div className="panel">
      <h3>My results</h3>
      {!results && <div className="spinner" />}
      {results && (
        <DataTable
          columns={[
            { key: "code", header: "Course" },
            { key: "exam_name", header: "Exam" },
            { key: "marks_obtained", header: "Marks", render: (r) => `${r.marks_obtained} / ${r.max_marks}` },
            { key: "grade", header: "Grade", render: (r) => <Badge tone="success">{r.grade || "—"}</Badge> },
          ]}
          rows={results}
          emptyText="No results published yet."
        />
      )}
    </div>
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
      <div className="panel">
        <h3>Enter grades</h3>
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
