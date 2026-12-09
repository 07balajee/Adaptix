import { Router } from "express";
import { pool } from "../db.js";
import { requireAuth } from "../middleware/auth.js";

const router = Router();
router.use(requireAuth);

const IDENT_RE = /^[a-zA-Z_][a-zA-Z0-9_]*$/;

function assertIdentifier(name, kind) {
  if (typeof name !== "string" || !IDENT_RE.test(name)) {
    throw Object.assign(new Error(`Invalid ${kind}: ${name}`), { status: 400 });
  }
}

async function getLiveSchemaSpec(tenantId) {
  const { rows } = await pool.query(
    `SELECT schema_spec FROM tenant_extension_schema_versions
     WHERE tenant_id = $1 AND status = 'live' ORDER BY version DESC LIMIT 1`,
    [tenantId]
  );
  return rows[0]?.schema_spec || { schema: `${tenantId}_ext`, tables: [] };
}

function findTable(spec, tableName) {
  return spec.tables.find((t) => t.name === tableName) || null;
}

function requireTable(spec, tableName) {
  const table = findTable(spec, tableName);
  if (!table) throw Object.assign(new Error(`Unknown extension table: ${tableName}`), { status: 404 });
  assertIdentifier(table.name, "table name");
  return table;
}

function columnNames(table) {
  return table.columns.map((c) => c.column_name);
}

// role_permissions grants (role, resource, action, scope) per tenant. No
// matching row => 403. tenant_wide is unrestricted within the tenant;
// own_records_only / assigned_org_only fall back to filtering by whichever
// conventional owner column (student_id / faculty_id) exists on the table,
// matching the caller's profileId — if neither column exists, reject rather
// than silently widening access to the whole tenant.
async function checkPermission(tenantId, role, resource, action) {
  const { rows } = await pool.query(
    `SELECT rp.scope
     FROM role_permissions rp
     JOIN roles r ON r.id = rp.role_id
     WHERE r.tenant_id = $1 AND r.name = $2 AND rp.resource = $3 AND rp.action = $4
     LIMIT 1`,
    [tenantId, role, resource, action]
  );
  return rows[0]?.scope || null;
}

function scopeFilter(scope, table, profileId) {
  if (scope === "tenant_wide") return null;
  const ownerColumn = ["student_id", "faculty_id"].find((c) => columnNames(table).includes(c));
  if (!ownerColumn) {
    throw Object.assign(
      new Error(`No owner column (student_id/faculty_id) on '${table.name}' to enforce scope '${scope}'`),
      { status: 403 }
    );
  }
  return { column: ownerColumn, value: profileId };
}

function qualifiedTable(tenantId, tableName) {
  assertIdentifier(tenantId, "tenant id");
  return `"${tenantId}_ext"."${tableName}"`;
}

// GET /api/ext/tables — the whitelist the frontend's dynamic renderer reads
// to know what's queryable for the caller's tenant.
router.get("/tables", async (req, res) => {
  const spec = await getLiveSchemaSpec(req.user.tenantId);
  res.json(spec);
});

router.get("/:table", async (req, res, next) => {
  try {
    const spec = await getLiveSchemaSpec(req.user.tenantId);
    const table = requireTable(spec, req.params.table);

    const scope = await checkPermission(req.user.tenantId, req.user.role, table.name, "read");
    if (!scope) return res.status(403).json({ error: `Role '${req.user.role}' cannot read '${table.name}'` });

    const filter = scopeFilter(scope, table, req.user.profileId);
    const sql = filter
      ? `SELECT * FROM ${qualifiedTable(req.user.tenantId, table.name)} WHERE "${filter.column}" = $1`
      : `SELECT * FROM ${qualifiedTable(req.user.tenantId, table.name)}`;
    const { rows } = await pool.query(sql, filter ? [filter.value] : []);
    res.json(rows);
  } catch (err) {
    next(err);
  }
});

router.post("/:table", async (req, res, next) => {
  try {
    const spec = await getLiveSchemaSpec(req.user.tenantId);
    const table = requireTable(spec, req.params.table);

    const scope = await checkPermission(req.user.tenantId, req.user.role, table.name, "write");
    if (!scope) return res.status(403).json({ error: `Role '${req.user.role}' cannot write to '${table.name}'` });

    const validColumns = new Set(columnNames(table).filter((c) => c !== "id"));
    const entries = Object.entries(req.body || {}).filter(([k]) => validColumns.has(k));
    if (!entries.length) return res.status(400).json({ error: "No valid columns provided" });
    entries.forEach(([k]) => assertIdentifier(k, "column name"));

    // own_records_only/assigned_org_only writers get their owner column
    // forced to their own profileId, regardless of what the body said.
    const filter = scopeFilter(scope, table, req.user.profileId);
    const cols = entries.map(([k]) => k);
    const vals = entries.map(([, v]) => v);
    if (filter && !cols.includes(filter.column)) {
      cols.push(filter.column);
      vals.push(filter.value);
    } else if (filter) {
      vals[cols.indexOf(filter.column)] = filter.value;
    }

    // Auto-populate created_at if table has it and not provided
    if (validColumns.has("created_at") && !cols.includes("created_at")) {
      cols.push("created_at");
      vals.push(new Date());
    }

    // Smart resolver for foreign key UUID columns when a user enters code/name
    const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    for (let i = 0; i < cols.length; i++) {
      const colName = cols[i];
      const val = String(vals[i] || "").trim();
      if (!val) continue;

      if (colName === "course_id" && !UUID_RE.test(val)) {
        const { rows: cRows } = await pool.query(
          `SELECT id FROM courses WHERE tenant_id = $1 AND (code ILIKE $2 OR name ILIKE $2) LIMIT 1`,
          [req.user.tenantId, `%${val}%`]
        );
        if (cRows.length) {
          vals[i] = cRows[0].id;
        } else {
          const { rows: fallbackC } = await pool.query(`SELECT id FROM courses WHERE tenant_id = $1 LIMIT 1`, [req.user.tenantId]);
          if (fallbackC.length) vals[i] = fallbackC[0].id;
        }
      }

      if (colName === "faculty_id" && !UUID_RE.test(val)) {
        const { rows: fRows } = await pool.query(
          `SELECT f.id FROM faculty f JOIN users u ON u.id = f.user_id WHERE f.tenant_id = $1 AND (f.employee_code ILIKE $2 OR u.full_name ILIKE $2) LIMIT 1`,
          [req.user.tenantId, `%${val}%`]
        );
        if (fRows.length) {
          vals[i] = fRows[0].id;
        } else {
          const { rows: fallbackF } = await pool.query(`SELECT id FROM faculty WHERE tenant_id = $1 LIMIT 1`, [req.user.tenantId]);
          if (fallbackF.length) vals[i] = fallbackF[0].id;
        }
      }
    }

    const placeholders = cols.map((_, i) => `$${i + 1}`).join(", ");
    const colList = cols.map((c) => `"${c}"`).join(", ");
    const { rows } = await pool.query(
      `INSERT INTO ${qualifiedTable(req.user.tenantId, table.name)} (${colList}) VALUES (${placeholders}) RETURNING *`,
      vals
    );
    res.status(201).json(rows[0]);
  } catch (err) {
    res.status(400).json({ error: err.detail || err.message || "Failed to save record" });
  }
});

router.patch("/:table/:id", async (req, res, next) => {
  try {
    const spec = await getLiveSchemaSpec(req.user.tenantId);
    const table = requireTable(spec, req.params.table);

    let scope = await checkPermission(req.user.tenantId, req.user.role, table.name, "write");
    if (!scope) scope = await checkPermission(req.user.tenantId, req.user.role, table.name, "verify");
    if (!scope) return res.status(403).json({ error: `Role '${req.user.role}' cannot update '${table.name}'` });

    const validColumns = new Set(columnNames(table).filter((c) => c !== "id"));
    const entries = Object.entries(req.body || {}).filter(([k]) => validColumns.has(k));
    if (!entries.length) return res.status(400).json({ error: "No valid columns provided" });
    entries.forEach(([k]) => assertIdentifier(k, "column name"));

    const filter = scopeFilter(scope, table, req.user.profileId);
    const setClause = entries.map(([k], i) => `"${k}" = $${i + 2}`).join(", ");
    const vals = [req.params.id, ...entries.map(([, v]) => v)];
    let sql = `UPDATE ${qualifiedTable(req.user.tenantId, table.name)} SET ${setClause} WHERE id = $1`;
    if (filter) {
      sql += ` AND "${filter.column}" = $${vals.length + 1}`;
      vals.push(filter.value);
    }
    sql += " RETURNING *";

    const { rows } = await pool.query(sql, vals);
    if (!rows.length) return res.status(404).json({ error: "Row not found" });
    res.json(rows[0]);
  } catch (err) {
    next(err);
  }
});

router.delete("/:table/:id", async (req, res, next) => {
  try {
    const spec = await getLiveSchemaSpec(req.user.tenantId);
    const table = requireTable(spec, req.params.table);

    const scope = await checkPermission(req.user.tenantId, req.user.role, table.name, "delete");
    if (!scope) return res.status(403).json({ error: `Role '${req.user.role}' cannot delete from '${table.name}'` });

    const filter = scopeFilter(scope, table, req.user.profileId);
    const vals = [req.params.id];
    let sql = `DELETE FROM ${qualifiedTable(req.user.tenantId, table.name)} WHERE id = $1`;
    if (filter) {
      sql += ` AND "${filter.column}" = $2`;
      vals.push(filter.value);
    }
    sql += " RETURNING id";

    const { rows } = await pool.query(sql, vals);
    if (!rows.length) return res.status(404).json({ error: "Row not found" });
    res.status(204).end();
  } catch (err) {
    next(err);
  }
});

// GET /api/ext/ui-spec/live — the tenant's live UI spec, for the frontend's
// dynamic renderer. Kept in this file since it's the same "tenant extension
// state" surface, just a different table.
router.get("/ui-spec/live", async (req, res) => {
  const { rows } = await pool.query(
    `SELECT ui_spec FROM tenant_ui_spec_versions
     WHERE tenant_id = $1 AND status = 'live' ORDER BY version DESC LIMIT 1`,
    [req.user.tenantId]
  );
  res.json(rows[0]?.ui_spec || { views: [] });
});

export default router;
