// Runs once (via the "pretest" npm script) before node's test runner starts
// executing test files, which run as separate, potentially concurrent
// processes — applying schema.sql from every file's own before() hook race
// on statements like `CREATE EXTENSION IF NOT EXISTS`. Applying it once here
// avoids that race; per-file hooks only need to truncate + reseed.
import "./testEnv.js";
import pg from "pg";
import { applySchema } from "./dbSetup.js";

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
await applySchema(pool);
await pool.end();
console.log("Test database schema applied.");
