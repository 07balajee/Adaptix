import "./testEnv.js";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import jwt from "jsonwebtoken";

import { pool } from "../src/db.js";
import app from "../src/server.js";
import { resetTestDatabase, seedFixtureTenants, seedExtensionFixture, TENANT_A, TENANT_B } from "./dbSetup.js";

let fixtures;

before(async () => {
  await resetTestDatabase(pool);
  fixtures = await seedFixtureTenants(pool);
  await seedExtensionFixture(pool, TENANT_A);
  // Tenant B deliberately gets no extension fixture, to prove schema isolation.
});

after(async () => {
  await pool.end();
});

function tokenFor(tenantId, role, profile) {
  return jwt.sign(
    { sub: profile.userId, tenantId, role, profileId: profile.profileId, email: `${role}@${tenantId}.test`, fullName: `Test ${role}` },
    process.env.JWT_SECRET,
    { expiresIn: "1h" }
  );
}

test("GET /api/ext/tables returns the tenant's live schema_spec", async () => {
  const facultyA = tokenFor(TENANT_A, "faculty", { userId: fixtures[TENANT_A].facultyUserId, profileId: fixtures[TENANT_A].facultyProfileId });
  const res = await request(app).get("/api/ext/tables").set("Authorization", `Bearer ${facultyA}`);
  assert.equal(res.status, 200);
  assert.ok(res.body.tables.some((t) => t.name === "volunteer_hours"));
});

test("a role with tenant_wide read permission sees all rows for the table", async () => {
  const facultyA = tokenFor(TENANT_A, "faculty", { userId: fixtures[TENANT_A].facultyUserId, profileId: fixtures[TENANT_A].facultyProfileId });
  await request(app)
    .post("/api/ext/volunteer_hours")
    .set("Authorization", `Bearer ${facultyA}`)
    .send({ student_id: fixtures[TENANT_A].studentProfileId, hours: 3, status: "pending" });
  await request(app)
    .post("/api/ext/volunteer_hours")
    .set("Authorization", `Bearer ${facultyA}`)
    .send({ student_id: "00000000-0000-0000-0000-000000000000", hours: 5, status: "pending" });

  const res = await request(app).get("/api/ext/volunteer_hours").set("Authorization", `Bearer ${facultyA}`);
  assert.equal(res.status, 200);
  assert.equal(res.body.length, 2);
});

test("own_records_only scope filters to the caller's own rows via student_id", async () => {
  const studentA = tokenFor(TENANT_A, "student", { userId: fixtures[TENANT_A].studentUserId, profileId: fixtures[TENANT_A].studentProfileId });
  const res = await request(app).get("/api/ext/volunteer_hours").set("Authorization", `Bearer ${studentA}`);
  assert.equal(res.status, 200);
  assert.ok(res.body.length >= 1);
  assert.ok(res.body.every((r) => r.student_id === fixtures[TENANT_A].studentProfileId));
});

test("a role with no matching role_permissions row is rejected with 403", async () => {
  const studentA = tokenFor(TENANT_A, "student", { userId: fixtures[TENANT_A].studentUserId, profileId: fixtures[TENANT_A].studentProfileId });
  const res = await request(app).delete("/api/ext/volunteer_hours/00000000-0000-0000-0000-000000000000").set("Authorization", `Bearer ${studentA}`);
  assert.equal(res.status, 403);
});

test("own_records_only scope on a table with no owner column is rejected with 403", async () => {
  await pool.query(
    `INSERT INTO role_permissions (role_id, resource, action, scope)
     SELECT id, 'volunteer_orgs', 'read', 'own_records_only' FROM roles WHERE tenant_id=$1 AND name='student'`,
    [TENANT_A]
  );
  const studentA = tokenFor(TENANT_A, "student", { userId: fixtures[TENANT_A].studentUserId, profileId: fixtures[TENANT_A].studentProfileId });
  const res = await request(app).get("/api/ext/volunteer_orgs").set("Authorization", `Bearer ${studentA}`);
  assert.equal(res.status, 403);
});

test("an unknown table returns 404", async () => {
  const facultyA = tokenFor(TENANT_A, "faculty", { userId: fixtures[TENANT_A].facultyUserId, profileId: fixtures[TENANT_A].facultyProfileId });
  const res = await request(app).get("/api/ext/not_a_real_table").set("Authorization", `Bearer ${facultyA}`);
  assert.equal(res.status, 404);
});

test("tenant B (no promoted extension) cannot see tenant A's extension table", async () => {
  const facultyB = tokenFor(TENANT_B, "faculty", { userId: fixtures[TENANT_B].facultyUserId, profileId: fixtures[TENANT_B].facultyProfileId });
  const res = await request(app).get("/api/ext/volunteer_hours").set("Authorization", `Bearer ${facultyB}`);
  assert.equal(res.status, 404);
});

test("PATCH updates a row and respects RETURNING scoping", async () => {
  const facultyA = tokenFor(TENANT_A, "faculty", { userId: fixtures[TENANT_A].facultyUserId, profileId: fixtures[TENANT_A].facultyProfileId });
  const created = await request(app)
    .post("/api/ext/volunteer_hours")
    .set("Authorization", `Bearer ${facultyA}`)
    .send({ student_id: fixtures[TENANT_A].studentProfileId, hours: 2, status: "pending" });

  const res = await request(app)
    .patch(`/api/ext/volunteer_hours/${created.body.id}`)
    .set("Authorization", `Bearer ${facultyA}`)
    .send({ status: "verified" });
  assert.equal(res.status, 200);
  assert.equal(res.body.status, "verified");
});
