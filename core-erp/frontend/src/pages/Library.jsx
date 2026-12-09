import { useEffect, useState } from "react";
import { useAuth } from "../context/AuthContext.jsx";
import { api } from "../lib/api.js";
import DataTable from "../components/DataTable.jsx";
import Badge from "../components/Badge.jsx";
import StatCard from "../components/StatCard.jsx";
import { IconLibrary } from "../components/icons.jsx";

function CatalogTab() {
  const [q, setQ] = useState("");
  const [books, setBooks] = useState(null);
  const [allBooks, setAllBooks] = useState(null);

  useEffect(() => { api("/library/books").then(setAllBooks); }, []);

  useEffect(() => {
    const handle = setTimeout(() => {
      api(`/library/books?q=${encodeURIComponent(q)}`).then(setBooks);
    }, 200);
    return () => clearTimeout(handle);
  }, [q]);

  const totalCopies = (allBooks || []).reduce((s, b) => s + Number(b.total_copies), 0);
  const available = (allBooks || []).reduce((s, b) => s + Number(b.available_copies), 0);
  const checkedOut = totalCopies - available;
  const categories = new Set((allBooks || []).map((b) => b.category)).size;

  return (
    <>
      <div className="stat-grid">
        <StatCard tone="violet" icon={IconLibrary} label="Distinct titles" value={allBooks ? allBooks.length : 0} />
        <StatCard tone="sapphire" icon={IconLibrary} label="Total copies" value={totalCopies} />
        <StatCard tone="emerald" icon={IconLibrary} label="Available now" value={available} />
        <StatCard tone={checkedOut > 0 ? "gold" : "indigo"} icon={IconLibrary} label="Checked out" value={checkedOut} />
      </div>
      <div className="panel">
        <div className="panel-title-row"><h3>Book catalog</h3><span className="panel-count">{categories} categories</span></div>
        <div className="inline-form">
          <div className="field" style={{ flex: 1 }}>
            <label>Search</label>
            <input placeholder="Search by title, author, or category…" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
        </div>
        {!books && <div className="spinner" />}
        {books && (
          <DataTable
            columns={[
              { key: "title", header: "Title" },
              { key: "author", header: "Author" },
              { key: "category", header: "Category" },
              {
                key: "available_copies", header: "Availability",
                render: (b) => (
                  <div style={{ minWidth: 120 }}>
                    <Badge tone={b.available_copies > 0 ? "success" : "danger"}>
                      {b.available_copies} / {b.total_copies} available
                    </Badge>
                    <div className="progress-bar" style={{ marginTop: 6 }}><span style={{ width: `${(b.available_copies / b.total_copies) * 100}%` }} /></div>
                  </div>
                ),
              },
            ]}
            rows={books}
            emptyText="No books match your search."
          />
        )}
      </div>
    </>
  );
}

function StudentIssuesTab() {
  const [issues, setIssues] = useState(null);
  useEffect(() => { api("/library/me").then(setIssues); }, []);

  if (!issues) return <div className="panel"><h3>My issued books</h3><div className="spinner" /></div>;

  const active = issues.filter((r) => !r.returned_at);
  const overdue = active.filter((r) => new Date(r.due_at) < new Date());
  const returned = issues.filter((r) => r.returned_at);

  return (
    <>
      <div className="stat-grid">
        <StatCard tone="violet" icon={IconLibrary} label="Currently borrowed" value={active.length} />
        <StatCard tone={overdue.length > 0 ? "ruby" : "emerald"} icon={IconLibrary} label="Overdue" value={overdue.length} />
        <StatCard tone="sapphire" icon={IconLibrary} label="Returned all-time" value={returned.length} />
        <StatCard tone="gold" icon={IconLibrary} label="Total borrowed" value={issues.length} />
      </div>
      <div className="panel">
        <h3>My issued books</h3>
        <DataTable
          columns={[
            { key: "title", header: "Title" },
            { key: "issued_at", header: "Issued", render: (r) => new Date(r.issued_at).toLocaleDateString() },
            { key: "due_at", header: "Due", render: (r) => new Date(r.due_at).toLocaleDateString() },
            {
              key: "status", header: "Status",
              render: (r) => r.returned_at
                ? <Badge tone="neutral">Returned</Badge>
                : new Date(r.due_at) < new Date()
                  ? <Badge tone="danger">Overdue</Badge>
                  : <Badge tone="success">With you</Badge>,
            },
          ]}
          rows={issues}
          emptyText="You haven't borrowed any books yet."
        />
      </div>
    </>
  );
}

function FacultyIssueReturnTab() {
  const [books, setBooks] = useState(null);
  const [students, setStudents] = useState(null);
  const [issues, setIssues] = useState(null);
  const [bookId, setBookId] = useState("");
  const [studentId, setStudentId] = useState("");
  const [dueAt, setDueAt] = useState(() => {
    const d = new Date(); d.setDate(d.getDate() + 14);
    return d.toISOString().slice(0, 10);
  });
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  const refresh = () => {
    api("/library/books").then(setBooks);
    api("/library/issues").then(setIssues);
  };

  useEffect(() => {
    refresh();
    api("/students").then((rows) => { setStudents(rows); if (rows[0]) setStudentId(rows[0].id); });
  }, []);

  useEffect(() => {
    if (books && !bookId && books[0]) setBookId(books[0].id);
  }, [books, bookId]);

  async function issue() {
    setBusy(true);
    setMessage("");
    try {
      await api("/library/issue", { method: "POST", body: { bookId, studentId, dueAt } });
      setMessage("Book issued.");
      refresh();
    } catch (err) {
      setMessage(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function returnBook(issueId) {
    setBusy(true);
    try {
      await api(`/library/return/${issueId}`, { method: "POST" });
      refresh();
    } finally {
      setBusy(false);
    }
  }

  const overdueCount = (issues || []).filter((r) => new Date(r.due_at) < new Date()).length;
  const dueSoonCount = (issues || []).filter((r) => {
    const days = Math.ceil((new Date(r.due_at) - new Date()) / (1000 * 60 * 60 * 24));
    return days >= 0 && days <= 3;
  }).length;
  const uniqueBorrowers = new Set((issues || []).map((r) => r.roll_number)).size;

  return (
    <>
      {issues && (
        <div className="stat-grid">
          <StatCard tone="violet" icon={IconLibrary} label="Active issues" value={issues.length} />
          <StatCard tone={overdueCount > 0 ? "ruby" : "emerald"} icon={IconLibrary} label="Overdue" value={overdueCount} />
          <StatCard tone="gold" icon={IconLibrary} label="Due within 3 days" value={dueSoonCount} />
          <StatCard tone="sapphire" icon={IconLibrary} label="Students borrowing" value={uniqueBorrowers} />
        </div>
      )}
      <div className="panel">
        <h3>Issue a book</h3>
        <div className="inline-form">
          <div className="field">
            <label>Book</label>
            <select value={bookId} onChange={(e) => setBookId(e.target.value)}>
              {(books || []).map((b) => <option key={b.id} value={b.id} disabled={b.available_copies < 1}>{b.title} ({b.available_copies} left)</option>)}
            </select>
          </div>
          <div className="field">
            <label>Student</label>
            <select value={studentId} onChange={(e) => setStudentId(e.target.value)}>
              {(students || []).map((s) => <option key={s.id} value={s.id}>{s.roll_number} — {s.full_name}</option>)}
            </select>
          </div>
          <div className="field">
            <label>Due date</label>
            <input type="date" value={dueAt} onChange={(e) => setDueAt(e.target.value)} />
          </div>
          <button className="btn-ghost" disabled={busy} onClick={issue}>Issue book</button>
        </div>
        {message && <p className="small-muted">{message}</p>}
      </div>

      <div className="panel">
        <div className="panel-title-row"><h3>Active issues</h3>{issues && <span className="panel-count">{issues.length}</span>}</div>
        {!issues && <div className="spinner" />}
        {issues && (
          <DataTable
            columns={[
              { key: "title", header: "Title" },
              { key: "roll_number", header: "Student" },
              { key: "due_at", header: "Due", render: (r) => new Date(r.due_at).toLocaleDateString() },
              {
                key: "status", header: "Status",
                render: (r) => new Date(r.due_at) < new Date() ? <Badge tone="danger">Overdue</Badge> : <Badge tone="success">Active</Badge>,
              },
              { key: "actions", header: "", render: (r) => <button className="btn-ghost" disabled={busy} onClick={() => returnBook(r.id)}>Mark returned</button> },
            ]}
            rows={issues}
            emptyText="No books currently issued."
          />
        )}
      </div>
    </>
  );
}

export default function Library() {
  const { user } = useAuth();
  const [tab, setTab] = useState("catalog");

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>Library</h1>
          <p>Book catalog and circulation.</p>
        </div>
      </div>
      <div className="tabs">
        <button className={`tab-btn ${tab === "catalog" ? "active" : ""}`} onClick={() => setTab("catalog")}>Book Catalog</button>
        <button className={`tab-btn ${tab === "mine" ? "active" : ""}`} onClick={() => setTab("mine")}>
          {user.role === "student" ? "My Books" : "Issue & Returns"}
        </button>
      </div>
      {tab === "catalog" && <CatalogTab />}
      {tab === "mine" && (user.role === "student" ? <StudentIssuesTab /> : <FacultyIssueReturnTab />)}
    </div>
  );
}
