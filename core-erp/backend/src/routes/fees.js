import { Router } from "express";
import { pool } from "../db.js";
import { requireAuth, requireRole } from "../middleware/auth.js";

const router = Router();
router.use(requireAuth);

// Module 5 — Fees & Finance: My Invoices (student)
router.get("/me", requireRole("student"), async (req, res) => {
  const { rows } = await pool.query(
    `SELECT * FROM fee_invoices WHERE student_id = $1 AND tenant_id = $2 ORDER BY due_date DESC`,
    [req.user.profileId, req.user.tenantId]
  );
  res.json(rows);
});

// Module 5 — Fees & Finance: Pay an invoice (student, self-service demo)
router.post("/:invoiceId/pay", requireRole("student"), async (req, res) => {
  const { rows } = await pool.query(
    `UPDATE fee_invoices SET paid = true, paid_at = now()
     WHERE id = $1 AND student_id = $2 AND tenant_id = $3 RETURNING *`,
    [req.params.invoiceId, req.user.profileId, req.user.tenantId]
  );
  if (!rows.length) return res.status(404).json({ error: "Invoice not found" });
  res.json(rows[0]);
});

// Module 5 — Fees & Finance: Overview (faculty only, read-only report)
router.get("/overview", requireRole("faculty"), async (req, res) => {
  const pending = (await pool.query(
    `SELECT f.id, f.label, f.amount, f.due_date, s.roll_number, u.full_name
     FROM fee_invoices f JOIN students s ON s.id = f.student_id JOIN users u ON u.id = s.user_id
     WHERE f.paid = false AND f.tenant_id = $1 ORDER BY f.due_date`,
    [req.user.tenantId]
  )).rows;
  const totals = (await pool.query(
    `SELECT
       COALESCE(SUM(amount) FILTER (WHERE paid), 0) AS collected,
       COALESCE(SUM(amount) FILTER (WHERE NOT paid), 0) AS pending
     FROM fee_invoices WHERE tenant_id = $1`,
    [req.user.tenantId]
  )).rows[0];
  res.json({ totals, pending });
});

export default router;
