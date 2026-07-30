import "./testEnv.js";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import jwt from "jsonwebtoken";

import { pool } from "../src/db.js";
import app from "../src/server.js";
import { resetTestDatabase, seedFixtureTenants, FIXTURE_PASSWORD, TENANT_A, TENANT_B } from "./dbSetup.js";

before(async () => {
  await resetTestDatabase(pool);
  await seedFixtureTenants(pool);
});

after(async () => {
  await pool.end();
});

test("login succeeds with correct credentials and issues a tenant-scoped JWT", async () => {
  const res = await request(app)
    .post("/api/auth/login")
    .send({ tenantId: TENANT_A, email: `faculty@${TENANT_A}.test`, password: FIXTURE_PASSWORD });

  assert.equal(res.status, 200);
  assert.equal(res.body.user.role, "faculty");

  const decoded = jwt.verify(res.body.token, process.env.JWT_SECRET);
  assert.equal(decoded.tenantId, TENANT_A);
  assert.equal(decoded.role, "faculty");
});

test("login fails with the wrong password", async () => {
  const res = await request(app)
    .post("/api/auth/login")
    .send({ tenantId: TENANT_A, email: `faculty@${TENANT_A}.test`, password: "wrong-password" });

  assert.equal(res.status, 401);
});

test("login fails when the email belongs to a different tenant", async () => {
  const res = await request(app)
    .post("/api/auth/login")
    .send({ tenantId: TENANT_B, email: `faculty@${TENANT_A}.test`, password: FIXTURE_PASSWORD });

  assert.equal(res.status, 401);
});

test("requireAuth rejects a request with no token", async () => {
  const res = await request(app).get("/api/students/");
  assert.equal(res.status, 401);
});

test("requireAuth rejects an invalid token", async () => {
  const res = await request(app).get("/api/students/").set("Authorization", "Bearer not-a-real-token");
  assert.equal(res.status, 401);
});

test("requireRole rejects a correctly authenticated user with the wrong role", async () => {
  const login = await request(app)
    .post("/api/auth/login")
    .send({ tenantId: TENANT_A, email: `student@${TENANT_A}.test`, password: FIXTURE_PASSWORD });

  const res = await request(app).get("/api/students/").set("Authorization", `Bearer ${login.body.token}`);
  assert.equal(res.status, 403);
});
