import { Router } from "express";
import { pool } from "../db.js";
import { requireAuth, requireRole } from "../middleware/auth.js";

const router = Router();
router.use(requireAuth);

// Module 6 — Library: Book Catalog (both roles, optional search)
router.get("/books", async (req, res) => {
  const q = `%${req.query.q || ""}%`;
  const { rows } = await pool.query(
    `SELECT * FROM library_books WHERE tenant_id = $1 AND (title ILIKE $2 OR author ILIKE $2 OR category ILIKE $2) ORDER BY title`,
    [req.user.tenantId, q]
  );
  res.json(rows);
});

// Module 6 — Library: My Issued Books (student)
router.get("/me", requireRole("student"), async (req, res) => {
  const { rows } = await pool.query(
    `SELECT i.*, b.title, b.author, b.isbn
     FROM library_issues i JOIN library_books b ON b.id = i.book_id
     WHERE i.student_id = $1 AND i.tenant_id = $2 ORDER BY i.issued_at DESC`,
    [req.user.profileId, req.user.tenantId]
  );
  res.json(rows);
});

// Module 6 — Library: Active issues across all students (faculty only)
router.get("/issues", requireRole("faculty"), async (req, res) => {
  const { rows } = await pool.query(
    `SELECT i.*, b.title, s.roll_number, u.full_name
     FROM library_issues i
     JOIN library_books b ON b.id = i.book_id
     JOIN students s ON s.id = i.student_id
     JOIN users u ON u.id = s.user_id
     WHERE i.returned_at IS NULL AND i.tenant_id = $1
     ORDER BY i.due_at`,
    [req.user.tenantId]
  );
  res.json(rows);
});

// Module 6 — Library: Issue a book (faculty only)
router.post("/issue", requireRole("faculty"), async (req, res) => {
  const { bookId, studentId, dueAt } = req.body || {};
  if (!bookId || !studentId || !dueAt) return res.status(400).json({ error: "bookId, studentId, dueAt are required" });

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const book = (await client.query(`SELECT * FROM library_books WHERE id = $1 AND tenant_id = $2 FOR UPDATE`, [bookId, req.user.tenantId])).rows[0];
    if (!book) throw Object.assign(new Error("Book not found"), { status: 404 });
    if (book.available_copies < 1) throw Object.assign(new Error("No copies available"), { status: 409 });

    const student = (await client.query(`SELECT id FROM students WHERE id = $1 AND tenant_id = $2`, [studentId, req.user.tenantId])).rows[0];
    if (!student) throw Object.assign(new Error("Student not found"), { status: 404 });

    await client.query(`UPDATE library_books SET available_copies = available_copies - 1 WHERE id = $1`, [bookId]);
    const issue = (await client.query(
      `INSERT INTO library_issues (tenant_id, book_id, student_id, due_at) VALUES ($1,$2,$3,$4) RETURNING *`,
      [req.user.tenantId, bookId, studentId, dueAt]
    )).rows[0];
    await client.query("COMMIT");
    res.status(201).json(issue);
  } catch (err) {
    await client.query("ROLLBACK");
    res.status(err.status || 500).json({ error: err.message });
  } finally {
    client.release();
  }
});

// Module 6 — Library: Return a book (faculty only)
router.post("/return/:issueId", requireRole("faculty"), async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const issue = (await client.query(
      `UPDATE library_issues SET returned_at = CURRENT_DATE WHERE id = $1 AND tenant_id = $2 AND returned_at IS NULL RETURNING *`,
      [req.params.issueId, req.user.tenantId]
    )).rows[0];
    if (!issue) throw Object.assign(new Error("Issue not found or already returned"), { status: 404 });
    await client.query(`UPDATE library_books SET available_copies = available_copies + 1 WHERE id = $1`, [issue.book_id]);
    await client.query("COMMIT");
    res.json(issue);
  } catch (err) {
    await client.query("ROLLBACK");
    res.status(err.status || 500).json({ error: err.message });
  } finally {
    client.release();
  }
});

export default router;
