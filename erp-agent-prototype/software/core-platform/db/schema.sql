-- =============================================================================
-- ERP Prototype — Core Platform Schema
-- Run this against both DATABASE_URL and SANDBOX_DATABASE_URL
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Extensions
-- ---------------------------------------------------------------------------
CREATE EXTENSION IF NOT EXISTS "pgcrypto";   -- for gen_random_uuid()

-- ---------------------------------------------------------------------------
-- Tenants
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS tenants (
    id          TEXT PRIMARY KEY,              -- e.g. 'college_b'
    name        TEXT NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- CORE SCHEMA  (shared by all tenants — agents must NEVER alter these)
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS students (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id        TEXT NOT NULL REFERENCES tenants(id),
    name             TEXT NOT NULL,
    enrollment_year  INT  NOT NULL,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS courses (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id   TEXT NOT NULL REFERENCES tenants(id),
    code        TEXT NOT NULL,
    name        TEXT NOT NULL,
    credits     FLOAT NOT NULL DEFAULT 3.0
);

CREATE TABLE IF NOT EXISTS enrollments (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id   TEXT NOT NULL REFERENCES tenants(id),
    student_id  UUID NOT NULL REFERENCES students(id),
    course_id   UUID NOT NULL REFERENCES courses(id),
    semester    INT  NOT NULL
);

CREATE TABLE IF NOT EXISTS grades (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id   TEXT NOT NULL REFERENCES tenants(id),
    student_id  UUID NOT NULL REFERENCES students(id),
    course_id   UUID NOT NULL REFERENCES courses(id),
    semester    INT  NOT NULL,
    grade       TEXT NOT NULL,
    credits     FLOAT NOT NULL
);

CREATE TABLE IF NOT EXISTS fees (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id   TEXT NOT NULL REFERENCES tenants(id),
    student_id  UUID NOT NULL REFERENCES students(id),
    amount      FLOAT NOT NULL,
    due_date    DATE  NOT NULL,
    paid        BOOLEAN NOT NULL DEFAULT false
);

CREATE TABLE IF NOT EXISTS attendance (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id   TEXT NOT NULL REFERENCES tenants(id),
    student_id  UUID NOT NULL REFERENCES students(id),
    course_id   UUID NOT NULL REFERENCES courses(id),
    date        DATE NOT NULL,
    present     BOOLEAN NOT NULL
);

-- ---------------------------------------------------------------------------
-- ROLES & PERMISSIONS  (core role catalogue — agents add tenant-scoped rows)
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS roles (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id   TEXT NOT NULL REFERENCES tenants(id),
    name        TEXT NOT NULL,
    is_core     BOOLEAN NOT NULL DEFAULT false,
    UNIQUE (tenant_id, name)
);

CREATE TABLE IF NOT EXISTS role_permissions (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    role_id     UUID NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
    resource    TEXT NOT NULL,          -- table or view name
    action      TEXT NOT NULL CHECK (action IN ('read','write','verify','delete')),
    scope       TEXT NOT NULL CHECK (scope IN ('own_records_only','assigned_org_only','tenant_wide'))
);

-- ---------------------------------------------------------------------------
-- CORE LOGIC FUNCTIONS REGISTRY
-- Tracks which shared functions exist and whether a tenant has overridden them
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS core_logic_functions (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name                  TEXT NOT NULL UNIQUE,
    description           TEXT,
    is_shared             BOOLEAN NOT NULL DEFAULT true
);

CREATE TABLE IF NOT EXISTS tenant_logic_overrides (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       TEXT NOT NULL REFERENCES tenants(id),
    function_name   TEXT NOT NULL REFERENCES core_logic_functions(name),
    override_code   TEXT NOT NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, function_name)
);

-- ---------------------------------------------------------------------------
-- TENANT EXTENSION MECHANISM
-- Tracks extra tables a tenant has added, versioned for approval/rollback
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS tenant_extension_schema_versions (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id    TEXT NOT NULL REFERENCES tenants(id),
    version      INT  NOT NULL DEFAULT 1,
    schema_spec  JSONB NOT NULL,          -- array of TableDef objects
    status       TEXT NOT NULL DEFAULT 'draft_preview'
                 CHECK (status IN ('draft_preview','live','superseded')),
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, version)
);

-- ---------------------------------------------------------------------------
-- TENANT UI SPEC VERSIONS
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS tenant_ui_spec_versions (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id   TEXT NOT NULL REFERENCES tenants(id),
    version     INT  NOT NULL DEFAULT 1,
    ui_spec     JSONB NOT NULL,           -- { views: [ { name, components[] } ] }
    status      TEXT NOT NULL DEFAULT 'draft_preview'
                CHECK (status IN ('draft_preview','live','superseded')),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, version)
);

-- ---------------------------------------------------------------------------
-- COMPONENT REGISTRY  (loaded from component_registry.json at startup)
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS component_registry (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    component_type          TEXT NOT NULL UNIQUE,
    required_props          JSONB NOT NULL,     -- string[]
    allowed_bindings_shape  TEXT NOT NULL,
    description             TEXT
);

-- ---------------------------------------------------------------------------
-- CHANGESET HISTORY  (every Composer output stored per tenant)
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS changeset_history (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       TEXT NOT NULL REFERENCES tenants(id),
    ordered_changeset JSONB NOT NULL,
    overall_result  TEXT CHECK (overall_result IN ('pass','fail','pending')),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- TENANT EXTENSION DATA TABLES (dynamic — applied by Validator into sandbox)
-- These schemas are created at runtime per tenant, e.g.:
--   CREATE SCHEMA IF NOT EXISTS college_b_ext;
--   CREATE TABLE college_b_ext.volunteer_orgs (...);
-- ---------------------------------------------------------------------------

-- Placeholder table that records which dynamic schemas have been applied:
CREATE TABLE IF NOT EXISTS applied_tenant_schemas (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id     TEXT NOT NULL REFERENCES tenants(id),
    schema_name   TEXT NOT NULL,          -- e.g. 'college_b_ext'
    applied_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    is_sandbox    BOOLEAN NOT NULL DEFAULT false,
    UNIQUE (tenant_id, schema_name, is_sandbox)
);
