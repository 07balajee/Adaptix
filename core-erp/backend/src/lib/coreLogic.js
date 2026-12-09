// src/lib/coreLogic.js
// -------------------
// Real implementations backing the `core_logic_functions` registry rows
// (gpa_calc, fee_calculation, attendance_percent_calc). Until now those
// rows were pure metadata — the agent pipeline reasoned about them, but
// nothing in this codebase actually computed them under those names. These
// are the base behavior every tenant gets when it has NOT installed an
// override; a tenant override (see sandbox.js) wraps or replaces this.
//
// Plain, synchronous, pre-fetched-data-in/value-out functions so they can
// be exposed by reference into a vm sandbox (see sandbox.js) and safely
// called from tenant-authored override code without exposing DB access.

// CGPA on a 10-point scale, unweighted across every exam result — each
// exam's marks_obtained is normalized against that exam's own max_marks.
export function gpaCalc(examResults, exams) {
  if (!examResults.length) return 0;
  let total = 0;
  for (const r of examResults) {
    const exam = exams.find((e) => e.id === r.exam_id);
    const maxMarks = exam ? Number(exam.max_marks) : 100;
    const pct = maxMarks > 0 ? Number(r.marks_obtained) / maxMarks : 0;
    total += pct * 10;
  }
  return Math.round((total / examResults.length) * 100) / 100;
}

// Total outstanding (unpaid) fee amount.
export function feeCalculation(feeInvoices) {
  return feeInvoices
    .filter((f) => !f.paid)
    .reduce((sum, f) => sum + Number(f.amount), 0);
}

// Attendance percentage — 'present' and 'late' both count as attended,
// matching routes/dashboard.js's existing student-summary query.
export function attendancePercentCalc(attendance) {
  if (!attendance.length) return null;
  const attended = attendance.filter((a) => a.status === "present" || a.status === "late").length;
  return Math.round((attended / attendance.length) * 100);
}
