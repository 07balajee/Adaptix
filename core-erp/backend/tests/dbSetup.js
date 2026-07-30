import { readFileSync } from "fs";
import { fileURLToPath } from "url";
import { dirname, join } from "path";
import bcrypt from "bcryptjs";

const __dirname = dirname(fileURLToPath(import.meta.url));

export const FIXTURE_PASSWORD = "testpass123";
export const TENANT_A = "test_tenant_a";
export const TENANT_B = "test_tenant_b";

export async function applySchema(pool) {
  const sql = readFileSync(join(__dirname, "..", "db", "schema.sql"), "utf-8");
  await pool.query(sql);
}

// core_erp_test is a dedicated, isolated database (never the real dev/demo
// core_erp) — truncating everything between runs is safe and simpler than
// tracking per-tenant delete ordering across every FK. Schema is applied
// once via the "pretest" script (tests/globalSetup.js), not here, since
// test files run as separate processes and would race on CREATE EXTENSION /
// CREATE TABLE statements otherwise.
export async function resetTestDatabase(pool) {
  await pool.query(`DROP SCHEMA IF EXISTS "${TENANT_A}_ext" CASCADE`);
  await pool.query(`DROP SCHEMA IF EXISTS "${TENANT_B}_ext" CASCADE`);
  await pool.query(`
    TRUNCATE
      applied_tenant_schemas, changeset_history, tenant_ui_spec_versions,
      tenant_extension_schema_versions, tenant_logic_overrides, core_logic_functions,
      component_registry, role_permissions, roles,
      library_issues, library_books, fee_invoices, exam_results, exams,
      attendance, enrollments, courses, students, faculty, users, tenants
    RESTART IDENTITY CASCADE
  `);
}

// Simulates what agents/promoter/promote.py would have already done for a
// tenant: a real "<tenant>_ext" schema/table, a matching schema_spec row,
// and role_permissions granting access to it — so ext.js can be tested
// without needing the Python pipeline in the loop.
export async function seedExtensionFixture(pool, tenantId) {
  const schema = `${tenantId}_ext`;
  await pool.query(`CREATE SCHEMA "${schema}"`);
  await pool.query(`
    CREATE TABLE "${schema}".volunteer_hours (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      student_id uuid NOT NULL,
      hours float NOT NULL,
      status text NOT NULL DEFAULT 'pending'
    )
  `);
  await pool.query(`
    CREATE TABLE "${schema}".volunteer_orgs (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      name text NOT NULL
    )
  `);

  const schemaSpec = {
    schema,
    tables: [
      {
        name: "volunteer_hours",
        columns: [
          { column_name: "id", data_type: "uuid", is_nullable: "NO" },
          { column_name: "student_id", data_type: "uuid", is_nullable: "NO" },
          { column_name: "hours", data_type: "double precision", is_nullable: "NO" },
          { column_name: "status", data_type: "text", is_nullable: "NO" },
        ],
      },
      {
        name: "volunteer_orgs",
        columns: [
          { column_name: "id", data_type: "uuid", is_nullable: "NO" },
          { column_name: "name", data_type: "text", is_nullable: "NO" },
        ],
      },
    ],
  };
  await pool.query(
    `INSERT INTO tenant_extension_schema_versions (tenant_id, version, schema_spec, status) VALUES ($1,1,$2::jsonb,'live')`,
    [tenantId, JSON.stringify(schemaSpec)]
  );

  await pool.query(
    `INSERT INTO role_permissions (role_id, resource, action, scope)
     SELECT id, 'volunteer_hours', 'read', 'tenant_wide' FROM roles WHERE tenant_id=$1 AND name='faculty'`,
    [tenantId]
  );
  await pool.query(
    `INSERT INTO role_permissions (role_id, resource, action, scope)
     SELECT id, 'volunteer_hours', 'write', 'tenant_wide' FROM roles WHERE tenant_id=$1 AND name='faculty'`,
    [tenantId]
  );
  await pool.query(
    `INSERT INTO role_permissions (role_id, resource, action, scope)
     SELECT id, 'volunteer_hours', 'read', 'own_records_only' FROM roles WHERE tenant_id=$1 AND name='student'`,
    [tenantId]
  );

  return { schema };
}

async function seedOneTenant(pool, tenantId, hash) {
  await pool.query(`INSERT INTO tenants (id, name) VALUES ($1,$2)`, [tenantId, tenantId]);
  await pool.query(
    `INSERT INTO roles (tenant_id, name, is_core) VALUES ($1,'student',true),($1,'faculty',true)`,
    [tenantId]
  );

  const facultyUser = (
    await pool.query(
      `INSERT INTO users (tenant_id, email, password_hash, full_name, role) VALUES ($1,$2,$3,'Test Faculty','faculty') RETURNING id`,
      [tenantId, `faculty@${tenantId}.test`, hash]
    )
  ).rows[0];
  const faculty = (
    await pool.query(
      `INSERT INTO faculty (tenant_id, user_id, employee_code, department, designation) VALUES ($1,$2,$3,'Testing','Tester') RETURNING id`,
      [tenantId, facultyUser.id, `FAC-${tenantId}`]
    )
  ).rows[0];

  const studentUser = (
    await pool.query(
      `INSERT INTO users (tenant_id, email, password_hash, full_name, role) VALUES ($1,$2,$3,'Test Student','student') RETURNING id`,
      [tenantId, `student@${tenantId}.test`, hash]
    )
  ).rows[0];
  const student = (
    await pool.query(
      `INSERT INTO students (tenant_id, user_id, roll_number, department, enrollment_year) VALUES ($1,$2,$3,'Testing',2024) RETURNING id`,
      [tenantId, studentUser.id, `ROLL-${tenantId}`]
    )
  ).rows[0];

  const book = (
    await pool.query(
      `INSERT INTO library_books (tenant_id, isbn, title, author, category, total_copies, available_copies)
       VALUES ($1,$2,'Test Book','Test Author','Testing',2,2) RETURNING id`,
      [tenantId, `ISBN-${tenantId}`]
    )
  ).rows[0];

  const invoice = (
    await pool.query(
      `INSERT INTO fee_invoices (tenant_id, student_id, label, amount, due_date, paid)
       VALUES ($1,$2,'Test Invoice',100,CURRENT_DATE + 30,false) RETURNING id`,
      [tenantId, student.id]
    )
  ).rows[0];

  return {
    facultyUserId: facultyUser.id,
    facultyProfileId: faculty.id,
    studentUserId: studentUser.id,
    studentProfileId: student.id,
    bookId: book.id,
    invoiceId: invoice.id,
  };
}

export async function seedFixtureTenants(pool) {
  const hash = await bcrypt.hash(FIXTURE_PASSWORD, 10);
  return {
    [TENANT_A]: await seedOneTenant(pool, TENANT_A, hash),
    [TENANT_B]: await seedOneTenant(pool, TENANT_B, hash),
  };
}
