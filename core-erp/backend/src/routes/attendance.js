import { Router } from "express";
import { pool } from "../db.js";
import { requireAuth, requireRole } from "../middleware/auth.js";

const router = Router();
router.use(requireAuth);

// Module 3 — Attendance: My Attendance (student), grouped with a % per course
router.get("/me", requireRole("student"), async (req, res) => {
  const { rows } = await pool.query(
    `SELECT a.*, c.code, c.name AS course_name
     FROM attendance a JOIN courses c ON c.id = a.course_id
     WHERE a.student_id = $1 AND a.tenant_id = $2 ORDER BY a.date DESC`,
    [req.user.profileId, req.user.tenantId]
  );

  const byCourse = {};
  for (const r of rows) {
    byCourse[r.code] ||= { code: r.code, course_name: r.course_name, present: 0, total: 0 };
    byCourse[r.code].total += 1;
    if (r.status === "present" || r.status === "late") byCourse[r.code].present += 1;
  }
  const summary = Object.values(byCourse).map((c) => ({ ...c, percent: Math.round((c.present / c.total) * 100) }));

  res.json({ records: rows, summary });
});

// Module 3 — Attendance: per-course report + roster to mark (faculty only)
router.get("/course/:courseId", requireRole("faculty"), async (req, res) => {
  const owns = await pool.query(
    `SELECT 1 FROM courses WHERE id = $1 AND faculty_id = $2 AND tenant_id = $3`,
    [req.params.courseId, req.user.profileId, req.user.tenantId]
  );
  if (!owns.rows.length) return res.status(403).json({ error: "You do not teach this course" });

  const roster = (await pool.query(
    `SELECT s.id, s.roll_number, u.full_name
     FROM enrollments e JOIN students s ON s.id = e.student_id JOIN users u ON u.id = s.user_id
     WHERE e.course_id = $1 AND e.tenant_id = $2 ORDER BY s.roll_number`,
    [req.params.courseId, req.user.tenantId]
  )).rows;

  const records = (await pool.query(
    `SELECT a.*, s.roll_number FROM attendance a JOIN students s ON s.id = a.student_id
     WHERE a.course_id = $1 AND a.tenant_id = $2 ORDER BY a.date DESC`,
    [req.params.courseId, req.user.tenantId]
  )).rows;

  res.json({ roster, records });
});

// Module 3 — Attendance: Mark Attendance (faculty only, upsert)
router.post("/", requireRole("faculty"), async (req, res) => {
  const { studentId, courseId, date, status } = req.body || {};
  if (!studentId || !courseId || !date || !status) return res.status(400).json({ error: "studentId, courseId, date, status are required" });

  const owns = await pool.query(
    `SELECT 1 FROM courses WHERE id = $1 AND faculty_id = $2 AND tenant_id = $3`,
    [courseId, req.user.profileId, req.user.tenantId]
  );
  if (!owns.rows.length) return res.status(403).json({ error: "You do not teach this course" });

  const { rows } = await pool.query(
    `INSERT INTO attendance (tenant_id, student_id, course_id, date, status) VALUES ($1,$2,$3,$4,$5)
     ON CONFLICT (student_id, course_id, date) DO UPDATE SET status = EXCLUDED.status
     RETURNING *`,
    [req.user.tenantId, studentId, courseId, date, status]
  );
  res.status(201).json(rows[0]);
});

export default router;
