import { Router } from "express";
import { pool } from "../db.js";
import { requireAuth, requireRole } from "../middleware/auth.js";

const router = Router();
router.use(requireAuth);

// Module 4 — Examinations: Exam schedule (both roles)
router.get("/", async (req, res) => {
  const { rows } = await pool.query(
    `SELECT e.*, c.code, c.name AS course_name
     FROM exams e JOIN courses c ON c.id = e.course_id
     WHERE e.tenant_id = $1
     ORDER BY e.exam_date`,
    [req.user.tenantId]
  );
  res.json(rows);
});

// Module 4 — Examinations: My Results (student)
router.get("/results/me", requireRole("student"), async (req, res) => {
  const { rows } = await pool.query(
    `SELECT r.*, e.name AS exam_name, e.max_marks, c.code, c.name AS course_name
     FROM exam_results r JOIN exams e ON e.id = r.exam_id JOIN courses c ON c.id = e.course_id
     WHERE r.student_id = $1 AND r.tenant_id = $2 ORDER BY e.exam_date DESC`,
    [req.user.profileId, req.user.tenantId]
  );
  res.json(rows);
});

// Module 4 — Examinations: Results for an exam (faculty only, must teach the course)
router.get("/:examId/results", requireRole("faculty"), async (req, res) => {
  const exam = (await pool.query(
    `SELECT e.*, c.faculty_id, c.code, c.name AS course_name FROM exams e JOIN courses c ON c.id = e.course_id WHERE e.id = $1 AND e.tenant_id = $2`,
    [req.params.examId, req.user.tenantId]
  )).rows[0];
  if (!exam) return res.status(404).json({ error: "Exam not found" });
  if (exam.faculty_id !== req.user.profileId) return res.status(403).json({ error: "You do not teach this course" });

  const roster = (await pool.query(
    `SELECT s.id AS student_id, s.roll_number, u.full_name
     FROM enrollments en JOIN students s ON s.id = en.student_id JOIN users u ON u.id = s.user_id
     WHERE en.course_id = $1 AND en.tenant_id = $2 ORDER BY s.roll_number`,
    [exam.course_id, req.user.tenantId]
  )).rows;

  const results = (await pool.query(`SELECT * FROM exam_results WHERE exam_id = $1 AND tenant_id = $2`, [req.params.examId, req.user.tenantId])).rows;
  const byStudent = Object.fromEntries(results.map((r) => [r.student_id, r]));

  res.json({
    exam,
    roster: roster.map((s) => ({ ...s, result: byStudent[s.student_id] || null })),
  });
});

// Module 4 — Examinations: Enter/update a grade (faculty only)
router.post("/:examId/results", requireRole("faculty"), async (req, res) => {
  const { studentId, marksObtained, grade } = req.body || {};
  if (!studentId || marksObtained === undefined) return res.status(400).json({ error: "studentId and marksObtained are required" });

  const exam = (await pool.query(
    `SELECT e.*, c.faculty_id FROM exams e JOIN courses c ON c.id = e.course_id WHERE e.id = $1 AND e.tenant_id = $2`,
    [req.params.examId, req.user.tenantId]
  )).rows[0];
  if (!exam) return res.status(404).json({ error: "Exam not found" });
  if (exam.faculty_id !== req.user.profileId) return res.status(403).json({ error: "You do not teach this course" });

  const { rows } = await pool.query(
    `INSERT INTO exam_results (tenant_id, exam_id, student_id, marks_obtained, grade) VALUES ($1,$2,$3,$4,$5)
     ON CONFLICT (exam_id, student_id) DO UPDATE SET marks_obtained = EXCLUDED.marks_obtained, grade = EXCLUDED.grade
     RETURNING *`,
    [req.user.tenantId, req.params.examId, studentId, marksObtained, grade || null]
  );
  res.status(201).json(rows[0]);
});

export default router;
