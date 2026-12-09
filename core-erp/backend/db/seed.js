// Seeds 4 isolated tenants (college_a..college_d), each with its own
// faculty/students/courses/attendance/exams/fees/library, plus the
// agent-facing registries (roles, core_logic_functions, component_registry,
// tenant_ui_spec_versions) that erp-agent-prototype's Context Agent reads.
// All demo accounts share the password "password123".
import pg from "pg";
import dotenv from "dotenv";
import bcrypt from "bcryptjs";

dotenv.config();

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const DEMO_PASSWORD = "password123";

const TENANTS = [
  {
    id: "college_a",
    name: "Northbridge Institute of Technology",
    roles: ["student", "faculty"],
    faculty: [
      { email: "priya.rao@college-a.edu", name: "Dr. Priya Rao", code: "FAC-A1", dept: "Computer Science", designation: "Professor" },
      { email: "arjun.mehta@college-a.edu", name: "Prof. Arjun Mehta", code: "FAC-A2", dept: "Electronics", designation: "Assistant Professor" },
    ],
    students: [
      { email: "riya.kapoor@college-a.edu", name: "Riya Kapoor", roll: "NIT22001", dept: "Computer Science", year: 2022 },
      { email: "karan.verma@college-a.edu", name: "Karan Verma", roll: "NIT22002", dept: "Computer Science", year: 2022 },
      { email: "sneha.joshi@college-a.edu", name: "Sneha Joshi", roll: "NIT23001", dept: "Electronics", year: 2023 },
      { email: "vikram.rao@college-a.edu", name: "Vikram Rao", roll: "NIT23002", dept: "Electronics", year: 2023 },
      { email: "ananya.singh@college-a.edu", name: "Ananya Singh", roll: "NIT21001", dept: "Computer Science", year: 2021 },
    ],
    courses: [
      { code: "CSE101", name: "Programming Fundamentals", dept: "Computer Science", credits: 3.0, facultyIdx: 0 },
      { code: "CSE201", name: "Data Structures", dept: "Computer Science", credits: 4.0, facultyIdx: 0 },
      { code: "ECE101", name: "Digital Electronics", dept: "Electronics", credits: 3.5, facultyIdx: 1 },
    ],
    books: [
      ["978-0132350884", "Clean Code", "Robert C. Martin", "Software Engineering", 3],
      ["978-0262033848", "Introduction to Algorithms", "Cormen et al.", "Computer Science", 2],
      ["978-0073380332", "Digital Design", "M. Morris Mano", "Electronics", 2],
    ],
  },
  {
    id: "college_b",
    name: "College B",
    roles: ["registrar", "student", "faculty"], // matches the original erp-agent-prototype fixture story
    faculty: [
      { email: "dr.sharma@core-erp.edu", name: "Dr. Anita Sharma", code: "FAC-001", dept: "Computer Science", designation: "Professor" },
      { email: "prof.iyer@core-erp.edu", name: "Prof. Raghav Iyer", code: "FAC-002", dept: "Mathematics", designation: "Associate Professor" },
    ],
    students: [
      { email: "alice@core-erp.edu", name: "Alice Johnson", roll: "CS22001", dept: "Computer Science", year: 2022 },
      { email: "bob@core-erp.edu", name: "Bob Smith", roll: "CS22002", dept: "Computer Science", year: 2022 },
      { email: "carol@core-erp.edu", name: "Carol Williams", roll: "CS23001", dept: "Computer Science", year: 2023 },
      { email: "david@core-erp.edu", name: "David Brown", roll: "MATH23001", dept: "Mathematics", year: 2023 },
      { email: "emma@core-erp.edu", name: "Emma Davis", roll: "CS21001", dept: "Computer Science", year: 2021 },
    ],
    courses: [
      { code: "CS101", name: "Intro to Programming", dept: "Computer Science", credits: 3.0, facultyIdx: 0 },
      { code: "CS201", name: "Data Structures", dept: "Computer Science", credits: 4.0, facultyIdx: 0 },
      { code: "MATH201", name: "Calculus II", dept: "Mathematics", credits: 4.0, facultyIdx: 1 },
    ],
    books: [
      ["978-0132350884", "Clean Code", "Robert C. Martin", "Software Engineering", 3],
      ["978-0262033848", "Introduction to Algorithms", "Cormen et al.", "Computer Science", 2],
      ["978-1441412238", "Calculus", "James Stewart", "Mathematics", 4],
    ],
  },
  {
    id: "college_c",
    name: "Silverlake Business College",
    roles: ["student", "faculty"],
    faculty: [
      { email: "meera.nair@college-c.edu", name: "Dr. Meera Nair", code: "FAC-C1", dept: "Business Administration", designation: "Professor" },
      { email: "rohit.das@college-c.edu", name: "Prof. Rohit Das", code: "FAC-C2", dept: "Finance", designation: "Assistant Professor" },
    ],
    students: [
      { email: "tanvi.shah@college-c.edu", name: "Tanvi Shah", roll: "SBC22001", dept: "Business Administration", year: 2022 },
      { email: "aditya.kumar@college-c.edu", name: "Aditya Kumar", roll: "SBC22002", dept: "Finance", year: 2022 },
      { email: "ishita.pillai@college-c.edu", name: "Ishita Pillai", roll: "SBC23001", dept: "Business Administration", year: 2023 },
      { email: "yash.agarwal@college-c.edu", name: "Yash Agarwal", roll: "SBC23002", dept: "Finance", year: 2023 },
      { email: "diya.menon@college-c.edu", name: "Diya Menon", roll: "SBC21001", dept: "Business Administration", year: 2021 },
    ],
    courses: [
      { code: "BUS101", name: "Principles of Management", dept: "Business Administration", credits: 3.0, facultyIdx: 0 },
      { code: "FIN201", name: "Corporate Finance", dept: "Finance", credits: 4.0, facultyIdx: 1 },
      { code: "BUS210", name: "Marketing Strategy", dept: "Business Administration", credits: 3.0, facultyIdx: 0 },
    ],
    books: [
      ["978-0134476839", "Principles of Marketing", "Philip Kotler", "Business", 3],
      ["978-1259918916", "Corporate Finance", "Ross & Westerfield", "Finance", 2],
      ["978-0134729231", "Management", "Robbins & Coulter", "Business", 2],
    ],
  },
  {
    id: "college_d",
    name: "Vantage Corporate Academy",
    roles: ["student", "faculty"],
    faculty: [
      { email: "sunita.rao@vantage-corp.edu", name: "Dr. Sunita Rao", code: "FAC-D1", dept: "Data Science", designation: "Professor" },
      { email: "vivek.malhotra@vantage-corp.edu", name: "Prof. Vivek Malhotra", code: "FAC-D2", dept: "Human Resources", designation: "Assistant Professor" },
    ],
    students: [
      { email: "neha.bhatt@vantage-corp.edu", name: "Neha Bhatt", roll: "VCA22001", dept: "Data Science", year: 2022 },
      { email: "rahul.saxena@vantage-corp.edu", name: "Rahul Saxena", roll: "VCA22002", dept: "Data Science", year: 2022 },
      { email: "pooja.iyer@vantage-corp.edu", name: "Pooja Iyer", roll: "VCA23001", dept: "Human Resources", year: 2023 },
      { email: "manish.reddy@vantage-corp.edu", name: "Manish Reddy", roll: "VCA23002", dept: "Human Resources", year: 2023 },
      { email: "kavya.pillai@vantage-corp.edu", name: "Kavya Pillai", roll: "VCA21001", dept: "Data Science", year: 2021 },
    ],
    courses: [
      { code: "DS101", name: "Foundations of Data Science", dept: "Data Science", credits: 4.0, facultyIdx: 0 },
      { code: "HR201", name: "Talent Management", dept: "Human Resources", credits: 3.0, facultyIdx: 1 },
      { code: "DS210", name: "Machine Learning Basics", dept: "Data Science", credits: 4.0, facultyIdx: 0 },
    ],
    books: [
      ["978-1492032649", "Hands-On Machine Learning", "Aurelien Geron", "Data Science", 3],
      ["978-1259096943", "Human Resource Management", "Gary Dessler", "HR", 2],
      ["978-1449361327", "Python for Data Analysis", "Wes McKinney", "Data Science", 2],
    ],
  },
];

async function upsertUser(client, tenantId, { email, fullName, role }) {
  const hash = await bcrypt.hash(DEMO_PASSWORD, 10);
  const res = await client.query(
    `INSERT INTO users (tenant_id, email, password_hash, full_name, role)
     VALUES ($1,$2,$3,$4,$5)
     ON CONFLICT (tenant_id, email) DO UPDATE SET full_name = EXCLUDED.full_name
     RETURNING id`,
    [tenantId, email, hash, fullName, role]
  );
  return res.rows[0].id;
}

async function seedTenant(client, tenant) {
  const { id: tenantId, name } = tenant;

  await client.query(
    `INSERT INTO tenants (id, name) VALUES ($1,$2) ON CONFLICT (id) DO NOTHING`,
    [tenantId, name]
  );

  // --- Roles (agent-facing registry) -----------------------------------
  for (const roleName of tenant.roles) {
    await client.query(
      `INSERT INTO roles (tenant_id, name, is_core) VALUES ($1,$2,true) ON CONFLICT (tenant_id, name) DO NOTHING`,
      [tenantId, roleName]
    );
  }
  if (tenant.roles.includes("registrar")) {
    const registrarRole = (await client.query(`SELECT id FROM roles WHERE tenant_id=$1 AND name='registrar'`, [tenantId])).rows[0];
    await client.query(
      `INSERT INTO role_permissions (role_id, resource, action, scope) VALUES ($1,'students','read','tenant_wide') ON CONFLICT DO NOTHING`,
      [registrarRole.id]
    );
    await client.query(
      `INSERT INTO role_permissions (role_id, resource, action, scope) VALUES ($1,'students','write','tenant_wide') ON CONFLICT DO NOTHING`,
      [registrarRole.id]
    );
  }
  const studentRole = (await client.query(`SELECT id FROM roles WHERE tenant_id=$1 AND name='student'`, [tenantId])).rows[0];
  if (studentRole) {
    await client.query(
      `INSERT INTO role_permissions (role_id, resource, action, scope) VALUES ($1,'exam_results','read','own_records_only') ON CONFLICT DO NOTHING`,
      [studentRole.id]
    );
  }

  // --- Faculty -----------------------------------------------------------
  const facultyIds = [];
  for (const f of tenant.faculty) {
    const userId = await upsertUser(client, tenantId, { email: f.email, fullName: f.name, role: "faculty" });
    const res = await client.query(
      `INSERT INTO faculty (tenant_id, user_id, employee_code, department, designation, phone)
       VALUES ($1,$2,$3,$4,$5,$6)
       ON CONFLICT (user_id) DO UPDATE SET department = EXCLUDED.department
       RETURNING id`,
      [tenantId, userId, f.code, f.dept, f.designation, "9" + Math.floor(100000000 + Math.random() * 899999999)]
    );
    facultyIds.push(res.rows[0].id);
  }

  // --- Students ------------------------------------------------------------
  const studentIds = {};
  for (const s of tenant.students) {
    const userId = await upsertUser(client, tenantId, { email: s.email, fullName: s.name, role: "student" });
    const res = await client.query(
      `INSERT INTO students (tenant_id, user_id, roll_number, department, enrollment_year, phone)
       VALUES ($1,$2,$3,$4,$5,$6)
       ON CONFLICT (user_id) DO UPDATE SET department = EXCLUDED.department
       RETURNING id`,
      [tenantId, userId, s.roll, s.dept, s.year, "9" + Math.floor(100000000 + Math.random() * 899999999)]
    );
    studentIds[s.roll] = res.rows[0].id;
  }

  // --- Courses -------------------------------------------------------------
  const courseIds = {};
  for (const c of tenant.courses) {
    const res = await client.query(
      `INSERT INTO courses (tenant_id, code, name, department, credits, faculty_id)
       VALUES ($1,$2,$3,$4,$5,$6)
       ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name
       RETURNING id`,
      [tenantId, c.code, c.name, c.dept, c.credits, facultyIds[c.facultyIdx]]
    );
    courseIds[c.code] = res.rows[0].id;
  }

  // --- Enrollments — spread students across the tenant's courses ----------
  const rolls = tenant.students.map((s) => s.roll);
  const codes = tenant.courses.map((c) => c.code);
  const enrollPlan = [
    [rolls[0], [codes[0], codes[1]]],
    [rolls[1], [codes[0]]],
    [rolls[2], [codes[0], codes[2]]],
    [rolls[3], [codes[2]]],
    [rolls[4], [codes[1], codes[2]]],
  ];
  for (const [roll, courseCodes] of enrollPlan) {
    for (const code of courseCodes) {
      await client.query(
        `INSERT INTO enrollments (tenant_id, student_id, course_id, semester) VALUES ($1,$2,$3,1)
         ON CONFLICT (student_id, course_id, semester) DO NOTHING`,
        [tenantId, studentIds[roll], courseIds[code]]
      );
    }
  }

  // --- Attendance (5 sessions per enrollment, mostly present) -------------
  const enrollments = (await client.query(
    `SELECT student_id, course_id FROM enrollments WHERE tenant_id = $1`,
    [tenantId]
  )).rows;
  const baseDate = new Date();
  baseDate.setDate(baseDate.getDate() - 14);
  for (const en of enrollments) {
    for (let i = 0; i < 5; i++) {
      const d = new Date(baseDate);
      d.setDate(d.getDate() + i * 3);
      const dateStr = d.toISOString().slice(0, 10);
      const roll = Math.random();
      const status = roll < 0.78 ? "present" : roll < 0.92 ? "absent" : "late";
      await client.query(
        `INSERT INTO attendance (tenant_id, student_id, course_id, date, status) VALUES ($1,$2,$3,$4,$5)
         ON CONFLICT (student_id, course_id, date) DO NOTHING`,
        [tenantId, en.student_id, en.course_id, dateStr, status]
      );
    }
  }

  // --- Exams + results -------------------------------------------------------
  for (const code of codes) {
    const courseId = courseIds[code];
    const midterm = (await client.query(
      `INSERT INTO exams (tenant_id, course_id, name, exam_date, max_marks) VALUES ($1,$2,'Midterm', CURRENT_DATE - INTERVAL '10 days', 50)
       ON CONFLICT (course_id, name) DO UPDATE SET exam_date = EXCLUDED.exam_date RETURNING id`,
      [tenantId, courseId]
    )).rows[0].id;
    await client.query(
      `INSERT INTO exams (tenant_id, course_id, name, exam_date, max_marks) VALUES ($1,$2,'Final', CURRENT_DATE + INTERVAL '20 days', 100)
       ON CONFLICT (course_id, name) DO UPDATE SET exam_date = EXCLUDED.exam_date`,
      [tenantId, courseId]
    );

    const enrolledHere = enrollments.filter((e) => e.course_id === courseId);
    for (const en of enrolledHere) {
      const marks = Math.round(30 + Math.random() * 20);
      const grade = marks >= 45 ? "A" : marks >= 38 ? "B" : "C";
      await client.query(
        `INSERT INTO exam_results (tenant_id, exam_id, student_id, marks_obtained, grade)
         VALUES ($1,$2,$3,$4,$5) ON CONFLICT (exam_id, student_id) DO NOTHING`,
        [tenantId, midterm, en.student_id, marks, grade]
      );
    }
  }

  // --- Fee invoices ------------------------------------------------------
  for (const roll of Object.keys(studentIds)) {
    await client.query(
      `INSERT INTO fee_invoices (tenant_id, student_id, label, amount, due_date, paid, paid_at)
       VALUES ($1,$2,'Semester 1 Tuition', 45000, CURRENT_DATE - INTERVAL '30 days', true, CURRENT_DATE - INTERVAL '25 days')
       ON CONFLICT (student_id, label) DO NOTHING`,
      [tenantId, studentIds[roll]]
    );
    await client.query(
      `INSERT INTO fee_invoices (tenant_id, student_id, label, amount, due_date, paid)
       VALUES ($1,$2,'Semester 2 Tuition', 45000, CURRENT_DATE + INTERVAL '15 days', false)
       ON CONFLICT (student_id, label) DO NOTHING`,
      [tenantId, studentIds[roll]]
    );
  }

  // --- Library -------------------------------------------------------------
  const bookIds = [];
  for (const [isbn, title, author, category, total] of tenant.books) {
    const res = await client.query(
      `INSERT INTO library_books (tenant_id, isbn, title, author, category, total_copies, available_copies)
       VALUES ($1,$2,$3,$4,$5,$6,$6)
       ON CONFLICT (tenant_id, isbn) DO UPDATE SET title = EXCLUDED.title
       RETURNING id`,
      [tenantId, isbn, title, author, category, total]
    );
    bookIds.push(res.rows[0].id);
  }
  const firstRoll = tenant.students[0].roll;
  await client.query(
    `INSERT INTO library_issues (tenant_id, book_id, student_id, issued_at, due_at, returned_at)
     VALUES ($1,$2,$3, CURRENT_DATE - INTERVAL '20 days', CURRENT_DATE - INTERVAL '6 days', CURRENT_DATE - INTERVAL '8 days')`,
    [tenantId, bookIds[0], studentIds[firstRoll]]
  );
  await client.query(
    `INSERT INTO library_issues (tenant_id, book_id, student_id, issued_at, due_at)
     VALUES ($1,$2,$3, CURRENT_DATE - INTERVAL '5 days', CURRENT_DATE + INTERVAL '9 days')`,
    [tenantId, bookIds[1], studentIds[firstRoll]]
  );
  await client.query(`UPDATE library_books SET available_copies = available_copies - 1 WHERE id = $1`, [bookIds[1]]);

  // --- Empty starting extension/UI-spec versions (agents fill these in) ----
  await client.query(
    `INSERT INTO tenant_extension_schema_versions (tenant_id, version, schema_spec, status)
     VALUES ($1, 1, '[]'::jsonb, 'live') ON CONFLICT (tenant_id, version) DO NOTHING`,
    [tenantId]
  );
  await client.query(
    `INSERT INTO tenant_ui_spec_versions (tenant_id, version, ui_spec, status)
     VALUES ($1, 1, $2::jsonb, 'live') ON CONFLICT (tenant_id, version) DO NOTHING`,
    [tenantId, JSON.stringify({ views: [{ name: "student_dashboard", components: [] }] })]
  );
}

async function seedGlobalRegistries(client) {
  await client.query(
    `INSERT INTO core_logic_functions (name, description, is_shared) VALUES
       ('gpa_calc', 'Calculates GPA from exam results', true),
       ('fee_calculation', 'Calculates total fees owed by a student', true),
       ('attendance_percent_calc', 'Calculates attendance percentage per course', true)
     ON CONFLICT (name) DO NOTHING`
  );
  await client.query(
    `INSERT INTO component_registry (component_type, required_props, allowed_bindings_shape, description) VALUES
       ('DataTable',     '["title","columns"]'::jsonb,       'table.field[]', 'Paginated sortable table'),
       ('StatCard',      '["title"]'::jsonb,                 'table.field[]', 'Summary stat card with aggregation'),
       ('Form',          '["title","submit_action"]'::jsonb, 'table.field[]', 'Data-entry form'),
       ('ApprovalQueue', '["role_required"]'::jsonb,         'table.field[]', 'Review queue for role-gated approval'),
       ('ComputedField', '["label","function_ref"]'::jsonb,  'table.field[]', 'Derived value from a logic function'),
       ('Chart',         '["title","chart_type"]'::jsonb,    'table.field[]', 'Bar/line/pie chart'),
       ('KanbanView',    '["title","status_field"]'::jsonb,  'table.field[]', 'Kanban board grouped by status enum')
     ON CONFLICT (component_type) DO NOTHING`
  );
}

async function main() {
  const client = await pool.connect();
  try {
    const existing = await client.query("SELECT COUNT(*) FROM users");
    if (Number(existing.rows[0].count) > 0) {
      console.log("Database already has users — skipping to avoid duplicate/inconsistent seed data.");
      console.log("To reseed from scratch: drop and recreate the core_erp database, then run db:init and db:seed again.");
      return;
    }

    await client.query("BEGIN");
    await seedGlobalRegistries(client);
    for (const tenant of TENANTS) {
      await seedTenant(client, tenant);
    }
    await client.query("COMMIT");

    console.log("Seed complete.\n");
    console.log("Demo accounts (all use password: password123)\n");
    for (const tenant of TENANTS) {
      console.log(`${tenant.name} (${tenant.id})`);
      console.log(`  Faculty: ${tenant.faculty.map((f) => f.email).join(", ")}`);
      console.log(`  Students: ${tenant.students.map((s) => s.email).join(", ")}\n`);
    }
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
