import { Router } from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { pool } from "../db.js";

const router = Router();

router.get("/tenants", async (req, res) => {
  const { rows } = await pool.query(`SELECT id, name FROM tenants ORDER BY name`);
  res.json(rows);
});

router.post("/login", async (req, res) => {
  const { tenantId, email, password } = req.body || {};
  if (!tenantId || !email || !password) {
    return res.status(400).json({ error: "tenantId, email and password are required" });
  }

  const { rows } = await pool.query(`SELECT * FROM users WHERE tenant_id = $1 AND email = $2`, [tenantId, email]);
  const user = rows[0];
  if (!user) return res.status(401).json({ error: "Invalid email or password" });

  const valid = await bcrypt.compare(password, user.password_hash);
  if (!valid) return res.status(401).json({ error: "Invalid email or password" });

  let profile = null;
  if (user.role === "student") {
    profile = (await pool.query(`SELECT * FROM students WHERE user_id = $1`, [user.id])).rows[0];
  } else if (user.role === "faculty") {
    profile = (await pool.query(`SELECT * FROM faculty WHERE user_id = $1`, [user.id])).rows[0];
  }
  // Any other role (e.g. an agent-created role like ngo_coordinator) has no
  // student/faculty profile table today — leave profile null rather than
  // mis-querying faculty for a role that isn't faculty.

  const token = jwt.sign(
    { sub: user.id, tenantId: user.tenant_id, role: user.role, profileId: profile?.id, email: user.email, fullName: user.full_name },
    process.env.JWT_SECRET,
    { expiresIn: "12h" }
  );

  res.json({
    token,
    user: { id: user.id, tenantId: user.tenant_id, email: user.email, fullName: user.full_name, role: user.role, profile },
  });
});

export default router;
