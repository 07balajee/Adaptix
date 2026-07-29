import { Router } from "express";
import { pool } from "../db.js";
import { requireAuth } from "../middleware/auth.js";

const router = Router();
router.use(requireAuth);

router.get("/summary", async (req, res) => {
  const tenantId = req.user.tenantId;

  if (req.user.role === "student") {
    const sid = req.user.profileId;
    const attendance = (await pool.query(
      `SELECT
         COUNT(*) FILTER (WHERE status IN ('present','late')) AS attended,
         COUNT(*) AS total
       FROM attendance WHERE student_id = $1 AND tenant_id = $2`,
      [sid, tenantId]
    )).rows[0];
    const pendingFees = (await pool.query(
      `SELECT COALESCE(SUM(amount),0) AS total FROM fee_invoices WHERE student_id = $1 AND tenant_id = $2 AND paid = false`,
      [sid, tenantId]
    )).rows[0];
    const upcomingExams = (await pool.query(
      `SELECT COUNT(*) FROM exams e JOIN enrollments en ON en.course_id = e.course_id
       WHERE en.student_id = $1 AND e.tenant_id = $2 AND e.exam_date >= CURRENT_DATE`,
      [sid, tenantId]
    )).rows[0];
    const booksOut = (await pool.query(
      `SELECT COUNT(*) FROM library_issues WHERE student_id = $1 AND tenant_id = $2 AND returned_at IS NULL`,
      [sid, tenantId]
    )).rows[0];

    return res.json({
      role: "student",
      attendancePercent: attendance.total > 0 ? Math.round((attendance.attended / attendance.total) * 100) : null,
      pendingFees: Number(pendingFees.total),
      upcomingExams: Number(upcomingExams.count),
      booksOut: Number(booksOut.count),
    });
  }

  const fid = req.user.profileId;
  const courses = (await pool.query(`SELECT COUNT(*) FROM courses WHERE faculty_id = $1 AND tenant_id = $2`, [fid, tenantId])).rows[0];
  const students = (await pool.query(
    `SELECT COUNT(DISTINCT e.student_id) FROM enrollments e JOIN courses c ON c.id = e.course_id WHERE c.faculty_id = $1 AND c.tenant_id = $2`,
    [fid, tenantId]
  )).rows[0];
  const ungraded = (await pool.query(
    `SELECT COUNT(*) FROM exams ex JOIN courses c ON c.id = ex.course_id
     WHERE c.faculty_id = $1 AND c.tenant_id = $2 AND ex.exam_date <= CURRENT_DATE
       AND NOT EXISTS (SELECT 1 FROM exam_results r WHERE r.exam_id = ex.id)`,
    [fid, tenantId]
  )).rows[0];
  const pendingFeeStudents = (await pool.query(
    `SELECT COUNT(DISTINCT student_id) FROM fee_invoices WHERE paid = false AND tenant_id = $1`,
    [tenantId]
  )).rows[0];

  res.json({
    role: "faculty",
    coursesTaught: Number(courses.count),
    studentsTaught: Number(students.count),
    examsToGrade: Number(ungraded.count),
    studentsWithDues: Number(pendingFeeStudents.count),
  });
});

export default router;
