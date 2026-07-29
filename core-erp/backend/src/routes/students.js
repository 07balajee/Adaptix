import { Router } from "express";
import { pool } from "../db.js";
import { requireAuth, requireRole } from "../middleware/auth.js";

const router = Router();
router.use(requireAuth);

// Module 1 — Student Records: My Profile
router.get("/me", requireRole("student"), async (req, res) => {
  const { rows } = await pool.query(
    `SELECT s.*, u.full_name, u.email
     FROM students s JOIN users u ON u.id = s.user_id
     WHERE s.id = $1 AND s.tenant_id = $2`,
    [req.user.profileId, req.user.tenantId]
  );
  res.json(rows[0] || null);
});

// Module 1 — Student Records: Student Directory (faculty only)
router.get("/", requireRole("faculty"), async (req, res) => {
  const { rows } = await pool.query(
    `SELECT s.id, s.roll_number, s.department, s.enrollment_year, s.phone, u.full_name, u.email
     FROM students s JOIN users u ON u.id = s.user_id
     WHERE s.tenant_id = $1
     ORDER BY s.roll_number`,
    [req.user.tenantId]
  );
  res.json(rows);
});

router.get("/:id", requireRole("faculty"), async (req, res) => {
  const { rows } = await pool.query(
    `SELECT s.*, u.full_name, u.email
     FROM students s JOIN users u ON u.id = s.user_id
     WHERE s.id = $1 AND s.tenant_id = $2`,
    [req.params.id, req.user.tenantId]
  );
  if (!rows[0]) return res.status(404).json({ error: "Student not found" });
  res.json(rows[0]);
});

export default router;
