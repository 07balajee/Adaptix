import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../lib/api.js";
import { useAuth } from "../context/AuthContext.jsx";
import StatCard from "../components/StatCard.jsx";
import Badge from "../components/Badge.jsx";
import {
  IconAttendance, IconFees, IconExams, IconLibrary, IconAcademics, IconStudents,
} from "../components/icons.jsx";

const QUICK_LINKS = [
  { to: "/students", label: "Student Records", icon: IconStudents, tone: "indigo" },
  { to: "/academics", label: "Academics", icon: IconAcademics, tone: "sapphire" },
  { to: "/attendance", label: "Attendance", icon: IconAttendance, tone: "emerald" },
  { to: "/exams", label: "Examinations", icon: IconExams, tone: "gold" },
  { to: "/fees", label: "Fees & Finance", icon: IconFees, tone: "ruby" },
  { to: "/library", label: "Library", icon: IconLibrary, tone: "violet" },
];

function fmtDate(d) {
  return new Date(d).toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

function daysUntil(d) {
  const diff = Math.ceil((new Date(d) - new Date()) / (1000 * 60 * 60 * 24));
  return diff;
}

function QuickActions() {
  return (
    <div className="quick-actions">
      {QUICK_LINKS.map((q) => (
        <Link key={q.to} to={q.to} className="quick-action">
          <span className={`qa-icon tone-${q.tone}`}><q.icon /></span>
          {q.label}
        </Link>
      ))}
    </div>
  );
}

function BreakdownList({ items, lowThreshold = 75 }) {
  if (!items || items.length === 0) return <div className="empty-state">No data yet.</div>;
  return (
    <div className="breakdown-list">
      {items.map((it) => (
        <div className={`breakdown-row${it.percent < lowThreshold ? " low" : ""}`} key={it.key}>
          <div className="breakdown-head">
            <span className="name">{it.label}</span>
            <span className="pct">{it.percent}%</span>
          </div>
          <div className="progress-bar"><span style={{ width: `${it.percent}%` }} /></div>
        </div>
      ))}
    </div>
  );
}

function RowList({ items, emptyText = "Nothing here." }) {
  if (!items || items.length === 0) return <div className="empty-state">{emptyText}</div>;
  return (
    <div className="row-list">
      {items.map((it) => (
        <div className="row-item" key={it.key}>
          <div className="ri-main">
            <div className="ri-title">{it.title}</div>
            {it.sub && <div className="ri-sub">{it.sub}</div>}
          </div>
          <div className="ri-side">{it.side}</div>
        </div>
      ))}
    </div>
  );
}

function StudentDashboard({ summary }) {
  const [attendance, setAttendance] = useState(null);
  const [exams, setExams] = useState(null);
  const [fees, setFees] = useState(null);
  const [books, setBooks] = useState(null);

  useEffect(() => {
    api("/attendance/me").then((d) => setAttendance(d.summary)).catch(() => setAttendance([]));
    api("/exams").then(setExams).catch(() => setExams([]));
    api("/fees/me").then(setFees).catch(() => setFees([]));
    api("/library/me").then(setBooks).catch(() => setBooks([]));
  }, []);

  const upcomingExams = (exams || [])
    .filter((e) => new Date(e.exam_date) >= new Date(new Date().toDateString()))
    .sort((a, b) => new Date(a.exam_date) - new Date(b.exam_date))
    .slice(0, 5)
    .map((e) => ({
      key: e.id,
      title: `${e.code} — ${e.name}`,
      sub: e.course_name,
      side: (
        <>
          {fmtDate(e.exam_date)}
          <br />
          <span className="small-muted">in {daysUntil(e.exam_date)}d</span>
        </>
      ),
    }));

  const pendingInvoices = (fees || [])
    .filter((f) => !f.paid)
    .sort((a, b) => new Date(a.due_date) - new Date(b.due_date))
    .slice(0, 5)
    .map((f) => ({
      key: f.id,
      title: f.label,
      sub: `₹${Number(f.amount).toLocaleString()}`,
      side: daysUntil(f.due_date) < 0
        ? <Badge tone="danger">Overdue</Badge>
        : <Badge tone="warning">Due {fmtDate(f.due_date)}</Badge>,
    }));

  const borrowedBooks = (books || [])
    .filter((b) => !b.returned_at)
    .sort((a, b) => new Date(a.due_at) - new Date(b.due_at))
    .slice(0, 5)
    .map((b) => ({
      key: b.id,
      title: b.title,
      sub: b.author,
      side: daysUntil(b.due_at) < 0
        ? <Badge tone="danger">Overdue</Badge>
        : <span className="small-muted">Due {fmtDate(b.due_at)}</span>,
    }));

  const attendanceItems = (attendance || []).map((c) => ({ key: c.code, label: `${c.code} — ${c.course_name}`, percent: c.percent }));

  return (
    <>
      <div className="stat-grid">
        <StatCard tone="emerald" icon={IconAttendance} label="Attendance" value={summary.attendancePercent} format={(v) => `${v}%`} />
        <StatCard tone="ruby" icon={IconFees} label="Pending fees" value={summary.pendingFees} format={(v) => `₹${v.toLocaleString()}`} />
        <StatCard tone="gold" icon={IconExams} label="Upcoming exams" value={summary.upcomingExams} />
        <StatCard tone="violet" icon={IconLibrary} label="Books checked out" value={summary.booksOut} />
      </div>

      <QuickActions />

      <div className="panel-grid">
        <div className="panel">
          <div className="panel-title-row">
            <h3>Attendance by course</h3>
            {attendance && <span className="panel-count">{attendance.length}</span>}
          </div>
          {!attendance ? <div className="spinner" /> : <BreakdownList items={attendanceItems} />}
          <Link to="/attendance" className="panel-link">View full attendance →</Link>
        </div>

        <div className="panel">
          <div className="panel-title-row">
            <h3>Upcoming exams</h3>
            {exams && <span className="panel-count">{upcomingExams.length}</span>}
          </div>
          {!exams ? <div className="spinner" /> : <RowList items={upcomingExams} emptyText="No upcoming exams scheduled." />}
          <Link to="/exams" className="panel-link">View exam schedule →</Link>
        </div>

        <div className="panel">
          <div className="panel-title-row">
            <h3>Fee invoices</h3>
            {fees && <span className="panel-count">{pendingInvoices.length}</span>}
          </div>
          {!fees ? <div className="spinner" /> : <RowList items={pendingInvoices} emptyText="No pending invoices — you're all paid up." />}
          <Link to="/fees" className="panel-link">Manage fees →</Link>
        </div>

        <div className="panel">
          <div className="panel-title-row">
            <h3>Books with you</h3>
            {books && <span className="panel-count">{borrowedBooks.length}</span>}
          </div>
          {!books ? <div className="spinner" /> : <RowList items={borrowedBooks} emptyText="No books currently borrowed." />}
          <Link to="/library" className="panel-link">Visit library →</Link>
        </div>
      </div>
    </>
  );
}

function FacultyDashboard({ summary }) {
  const [courses, setCourses] = useState(null);
  const [feesOverview, setFeesOverview] = useState(null);
  const [examList, setExamList] = useState(null);

  useEffect(() => {
    api("/courses/mine").then(setCourses).catch(() => setCourses([]));
    api("/fees/overview").then(setFeesOverview).catch(() => setFeesOverview(null));
    api("/exams").then(setExamList).catch(() => setExamList([]));
  }, []);

  const myCourseIds = new Set((courses || []).map((c) => c.id));
  const recentExams = (examList || [])
    .filter((e) => myCourseIds.has(e.course_id))
    .sort((a, b) => new Date(b.exam_date) - new Date(a.exam_date))
    .slice(0, 5)
    .map((e) => ({
      key: e.id,
      title: `${e.code} — ${e.name}`,
      sub: e.course_name,
      side: new Date(e.exam_date) <= new Date()
        ? <Badge tone="neutral">{fmtDate(e.exam_date)}</Badge>
        : <Badge tone="warning">{fmtDate(e.exam_date)}</Badge>,
    }));

  const coursesItems = (courses || []).map((c) => ({
    key: c.id,
    label: `${c.code} — ${c.name}`,
    percent: c.enrolled_count ? Math.min(100, Number(c.enrolled_count) * 4) : 0,
  }));

  const totalStudentsAcrossCourses = (courses || []).reduce((sum, c) => sum + Number(c.enrolled_count || 0), 0);

  const collected = feesOverview ? Number(feesOverview.totals.collected) : 0;
  const pending = feesOverview ? Number(feesOverview.totals.pending) : 0;
  const collectionRate = collected + pending > 0 ? Math.round((collected / (collected + pending)) * 100) : 0;

  const duesRows = (feesOverview?.pending || []).slice(0, 5).map((p) => ({
    key: p.id,
    title: p.full_name,
    sub: `${p.roll_number} · ${p.label}`,
    side: `₹${Number(p.amount).toLocaleString()}`,
  }));

  return (
    <>
      <div className="stat-grid">
        <StatCard tone="sapphire" icon={IconAcademics} label="Courses taught" value={summary.coursesTaught} />
        <StatCard tone="indigo" icon={IconStudents} label="Students taught" value={summary.studentsTaught} />
        <StatCard tone="gold" icon={IconExams} label="Exams to grade" value={summary.examsToGrade} />
        <StatCard tone="ruby" icon={IconFees} label="Students with dues" value={summary.studentsWithDues} />
      </div>

      <QuickActions />

      <div className="panel-grid">
        <div className="panel">
          <div className="panel-title-row">
            <h3>My courses — enrollment</h3>
            {courses && <span className="panel-count">{totalStudentsAcrossCourses} students</span>}
          </div>
          {!courses ? <div className="spinner" /> : <BreakdownList items={coursesItems} lowThreshold={0} />}
          <Link to="/academics" className="panel-link">Manage courses →</Link>
        </div>

        <div className="panel">
          <div className="panel-title-row">
            <h3>Fee collection rate</h3>
            {feesOverview && <span className="panel-count">{collectionRate}%</span>}
          </div>
          {!feesOverview ? <div className="spinner" /> : (
            <>
              <BreakdownList items={[{ key: "collection", label: `₹${collected.toLocaleString()} collected of ₹${(collected + pending).toLocaleString()}`, percent: collectionRate }]} lowThreshold={0} />
              <div style={{ marginTop: 16 }}>
                <RowList items={duesRows} emptyText="No pending dues — everyone is paid up." />
              </div>
            </>
          )}
          <Link to="/fees" className="panel-link">View fee overview →</Link>
        </div>

        <div className="panel">
          <div className="panel-title-row">
            <h3>Recent & upcoming exams</h3>
            {examList && <span className="panel-count">{recentExams.length}</span>}
          </div>
          {!examList ? <div className="spinner" /> : <RowList items={recentExams} emptyText="No exams scheduled for your courses." />}
          <Link to="/exams" className="panel-link">Enter grades →</Link>
        </div>
      </div>
    </>
  );
}

export default function Dashboard() {
  const { user } = useAuth();
  const [summary, setSummary] = useState(null);

  useEffect(() => {
    api("/dashboard/summary").then(setSummary).catch(() => setSummary(null));
  }, []);

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>Welcome back, {user?.fullName?.split(" ")[0]}</h1>
          <p>Here's what's happening across the core ERP right now.</p>
        </div>
      </div>

      {!summary && <div className="spinner" />}

      {summary && user?.role === "student" && <StudentDashboard user={user} summary={summary} />}
      {summary && user?.role === "faculty" && <FacultyDashboard user={user} summary={summary} />}

      <div className="panel">
        <h3>About this core ERP</h3>
        <p className="sub" style={{ margin: 0, lineHeight: 1.6 }}>
          This is the shared base application every college or company starts from — one core schema
          (student records, academics, attendance, examinations, fees, library), student and faculty
          logins, and nothing tenant-specific baked in. The Adaptix AI Forward Deployed Engineer reads
          this schema and layers each institution's custom modules, fields, and workflows on top of it
          without ever touching this core.
        </p>
      </div>
    </div>
  );
}
