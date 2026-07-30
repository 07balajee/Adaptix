import "./testEnv.js";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import jwt from "jsonwebtoken";

import { pool } from "../src/db.js";
import app from "../src/server.js";
import { resetTestDatabase, seedFixtureTenants, TENANT_A, TENANT_B } from "./dbSetup.js";

let fixtures;

before(async () => {
  await resetTestDatabase(pool);
  fixtures = await seedFixtureTenants(pool);
});

after(async () => {
  await pool.end();
});

function tokenFor(tenantId, role, profile) {
  return jwt.sign(
    {
      sub: profile.userId,
      tenantId,
      role,
      profileId: profile.profileId,
      email: `${role}@${tenantId}.test`,
      fullName: `Test ${role}`,
    },
    process.env.JWT_SECRET,
    { expiresIn: "1h" }
  );
}

test("a tenant A faculty JWT cannot see tenant B's student in the directory", async () => {
  const facultyA = tokenFor(TENANT_A, "faculty", {
    userId: fixtures[TENANT_A].facultyUserId,
    profileId: fixtures[TENANT_A].facultyProfileId,
  });

  const res = await request(app).get("/api/students/").set("Authorization", `Bearer ${facultyA}`);
  assert.equal(res.status, 200);
  assert.ok(!res.body.some((s) => s.roll_number === `ROLL-${TENANT_B}`));
});

test("a tenant A faculty JWT cannot fetch tenant B's student by id", async () => {
  const facultyA = tokenFor(TENANT_A, "faculty", {
    userId: fixtures[TENANT_A].facultyUserId,
    profileId: fixtures[TENANT_A].facultyProfileId,
  });

  const res = await request(app)
    .get(`/api/students/${fixtures[TENANT_B].studentProfileId}`)
    .set("Authorization", `Bearer ${facultyA}`);
  assert.equal(res.status, 404);
});

test("a tenant A student JWT cannot pay tenant B's fee invoice", async () => {
  const studentA = tokenFor(TENANT_A, "student", {
    userId: fixtures[TENANT_A].studentUserId,
    profileId: fixtures[TENANT_A].studentProfileId,
  });

  const res = await request(app)
    .post(`/api/fees/${fixtures[TENANT_B].invoiceId}/pay`)
    .set("Authorization", `Bearer ${studentA}`);
  assert.equal(res.status, 404);
});

// Regression test for the cross-tenant library-issue bug: POST /issue used to
// check the book's tenant_id but not the student's, so a faculty member could
// issue a book to another tenant's student by UUID.
test("a tenant A faculty JWT cannot issue a book to a tenant B student", async () => {
  const facultyA = tokenFor(TENANT_A, "faculty", {
    userId: fixtures[TENANT_A].facultyUserId,
    profileId: fixtures[TENANT_A].facultyProfileId,
  });

  const res = await request(app)
    .post("/api/library/issue")
    .set("Authorization", `Bearer ${facultyA}`)
    .send({ bookId: fixtures[TENANT_A].bookId, studentId: fixtures[TENANT_B].studentProfileId, dueAt: "2026-12-31" });

  assert.equal(res.status, 404);
});

test("a tenant A faculty JWT can issue a book to its own tenant's student", async () => {
  const facultyA = tokenFor(TENANT_A, "faculty", {
    userId: fixtures[TENANT_A].facultyUserId,
    profileId: fixtures[TENANT_A].facultyProfileId,
  });

  const res = await request(app)
    .post("/api/library/issue")
    .set("Authorization", `Bearer ${facultyA}`)
    .send({ bookId: fixtures[TENANT_A].bookId, studentId: fixtures[TENANT_A].studentProfileId, dueAt: "2026-12-31" });

  assert.equal(res.status, 201);
});
