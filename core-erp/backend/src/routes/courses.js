import { Router } from "express";
import { pool } from "../db.js";
import { requireAuth, requireRole } from "../middleware/auth.js";

const router = Router();
router.use(requireAuth);

// Module 2 — Academics: Course Catalog
router.get("/", async (req, res) => {
  const { rows } = await pool.query(
    `SELECT c.*, u.full_name AS faculty_name
     FROM courses c LEFT JOIN faculty f ON f.id = c.faculty_id
     LEFT JOIN users u ON u.id = f.user_id
     WHERE c.tenant_id = $1
     ORDER BY c.code`,
    [req.user.tenantId]
  );
  res.json(rows);
});

// Module 2 — Academics: My Enrollments (student) / My Courses (faculty)
router.get("/mine", async (req, res) => {
  if (req.user.role === "student") {
    const { rows } = await pool.query(
      `SELECT c.*, e.semester
       FROM enrollments e JOIN courses c ON c.id = e.course_id
       WHERE e.student_id = $1 AND e.tenant_id = $2 ORDER BY c.code`,
      [req.user.profileId, req.user.tenantId]
    );
    return res.json(rows);
  }
  const { rows } = await pool.query(
    `SELECT c.*, (SELECT COUNT(*) FROM enrollments e WHERE e.course_id = c.id) AS enrolled_count
     FROM courses c WHERE c.faculty_id = $1 AND c.tenant_id = $2 ORDER BY c.code`,
    [req.user.profileId, req.user.tenantId]
  );
  res.json(rows);
});

// Module 2 — Academics: Class Roster (faculty only, must teach the course)
router.get("/:id/roster", requireRole("faculty"), async (req, res) => {
  const owns = await pool.query(
    `SELECT 1 FROM courses WHERE id = $1 AND faculty_id = $2 AND tenant_id = $3`,
    [req.params.id, req.user.profileId, req.user.tenantId]
  );
  if (!owns.rows.length) return res.status(403).json({ error: "You do not teach this course" });

  const { rows } = await pool.query(
    `SELECT s.id, s.roll_number, u.full_name, e.semester
     FROM enrollments e JOIN students s ON s.id = e.student_id JOIN users u ON u.id = s.user_id
     WHERE e.course_id = $1 AND e.tenant_id = $2 ORDER BY s.roll_number`,
    [req.params.id, req.user.tenantId]
  );
  res.json(rows);
});

export default router;
