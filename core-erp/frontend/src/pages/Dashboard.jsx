import { useEffect, useState } from "react";
import { api } from "../lib/api.js";
import { useAuth } from "../context/AuthContext.jsx";
import StatCard from "../components/StatCard.jsx";
import { IconAttendance, IconFees, IconExams, IconLibrary, IconAcademics, IconStudents } from "../components/icons.jsx";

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

      {summary && user?.role === "student" && (
        <div className="stat-grid">
          <StatCard tone="emerald" icon={IconAttendance} label="Attendance" value={summary.attendancePercent} format={(v) => `${v}%`} />
          <StatCard tone="ruby" icon={IconFees} label="Pending fees" value={summary.pendingFees} format={(v) => `₹${v.toLocaleString()}`} />
          <StatCard tone="gold" icon={IconExams} label="Upcoming exams" value={summary.upcomingExams} />
          <StatCard tone="violet" icon={IconLibrary} label="Books checked out" value={summary.booksOut} />
        </div>
      )}

      {summary && user?.role === "faculty" && (
        <div className="stat-grid">
          <StatCard tone="sapphire" icon={IconAcademics} label="Courses taught" value={summary.coursesTaught} />
          <StatCard tone="indigo" icon={IconStudents} label="Students taught" value={summary.studentsTaught} />
          <StatCard tone="gold" icon={IconExams} label="Exams to grade" value={summary.examsToGrade} />
          <StatCard tone="ruby" icon={IconFees} label="Students with dues" value={summary.studentsWithDues} />
        </div>
      )}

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
