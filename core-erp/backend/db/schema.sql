-- =============================================================================
-- Core ERP — Base Schema (multi-tenant)
-- The common, vendor-neutral schema every deployment starts from before the
-- Adaptix AI Forward Deployed Engineer customizes it per college/company.
--
-- Multi-tenancy model: ONE shared schema, every core table carries tenant_id.
-- Agents NEVER alter these core tables. Per-tenant customizations (new
-- tables) live in a separate Postgres schema named "<tenant_id>_ext",
-- created at runtime by the Compiler/Validator agents — see
-- erp-agent-prototype/agents/validator/agent.py. That physical separation is
-- what guarantees a change for one tenant can never touch another tenant's
-- data or the core schema.
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ---------------------------------------------------------------------------
-- Tenants
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS tenants (
    id          TEXT PRIMARY KEY,              -- e.g. 'college_a'
    name        TEXT NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- Users & roles — student/faculty login only
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS users (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id     TEXT NOT NULL REFERENCES tenants(id),
    email         TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    full_name     TEXT NOT NULL,
    role          TEXT NOT NULL CHECK (role IN ('student', 'faculty')),
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, email)
);

-- ---------------------------------------------------------------------------
-- Module 1: Student Records
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS students (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id        TEXT NOT NULL REFERENCES tenants(id),
    user_id          UUID NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
    roll_number      TEXT NOT NULL,
    department       TEXT NOT NULL,
    enrollment_year  INT  NOT NULL,
    phone            TEXT,
    UNIQUE (tenant_id, roll_number)
);

CREATE TABLE IF NOT EXISTS faculty (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       TEXT NOT NULL REFERENCES tenants(id),
    user_id         UUID NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
    employee_code   TEXT NOT NULL,
    department      TEXT NOT NULL,
    designation     TEXT NOT NULL,
    phone           TEXT,
    UNIQUE (tenant_id, employee_code)
);

-- ---------------------------------------------------------------------------
-- Module 2: Academics
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS courses (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id   TEXT NOT NULL REFERENCES tenants(id),
    code        TEXT NOT NULL,
    name        TEXT NOT NULL,
    department  TEXT NOT NULL,
    credits     FLOAT NOT NULL DEFAULT 3.0,
    faculty_id  UUID REFERENCES faculty(id),
    UNIQUE (tenant_id, code)
);

CREATE TABLE IF NOT EXISTS enrollments (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id   TEXT NOT NULL REFERENCES tenants(id),
    student_id  UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
    course_id   UUID NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
    semester    INT  NOT NULL,
    UNIQUE (student_id, course_id, semester)
);

-- ---------------------------------------------------------------------------
-- Module 3: Attendance
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS attendance (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id   TEXT NOT NULL REFERENCES tenants(id),
    student_id  UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
    course_id   UUID NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
    date        DATE NOT NULL,
    status      TEXT NOT NULL CHECK (status IN ('present', 'absent', 'late')),
    UNIQUE (student_id, course_id, date)
);

-- ---------------------------------------------------------------------------
-- Module 4: Examinations
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS exams (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id   TEXT NOT NULL REFERENCES tenants(id),
    course_id   UUID NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
    name        TEXT NOT NULL,
    exam_date   DATE NOT NULL,
    max_marks   FLOAT NOT NULL DEFAULT 100,
    UNIQUE (course_id, name)
);

CREATE TABLE IF NOT EXISTS exam_results (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       TEXT NOT NULL REFERENCES tenants(id),
    exam_id         UUID NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
    student_id      UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
    marks_obtained  FLOAT NOT NULL,
    grade           TEXT,
    UNIQUE (exam_id, student_id)
);

-- ---------------------------------------------------------------------------
-- Module 5: Fees & Finance
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS fee_invoices (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id   TEXT NOT NULL REFERENCES tenants(id),
    student_id  UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
    label       TEXT NOT NULL,
    amount      FLOAT NOT NULL,
    due_date    DATE NOT NULL,
    paid        BOOLEAN NOT NULL DEFAULT false,
    paid_at     TIMESTAMPTZ,
    UNIQUE (student_id, label)
);

-- ---------------------------------------------------------------------------
-- Module 6: Library
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS library_books (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id           TEXT NOT NULL REFERENCES tenants(id),
    isbn                TEXT NOT NULL,
    title               TEXT NOT NULL,
    author              TEXT NOT NULL,
    category            TEXT NOT NULL,
    total_copies        INT NOT NULL DEFAULT 1,
    available_copies    INT NOT NULL DEFAULT 1,
    UNIQUE (tenant_id, isbn)
);

CREATE TABLE IF NOT EXISTS library_issues (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id   TEXT NOT NULL REFERENCES tenants(id),
    book_id     UUID NOT NULL REFERENCES library_books(id) ON DELETE CASCADE,
    student_id  UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
    issued_at   DATE NOT NULL DEFAULT CURRENT_DATE,
    due_at      DATE NOT NULL,
    returned_at DATE
);

-- =============================================================================
-- Agent-facing registries — read by the erp-agent-prototype pipeline
-- (Context/Compiler/Validator agents). Core-erp's own Express routes don't
-- use these; they exist so the AI Forward Deployed Engineer can introspect
-- what's customizable per tenant, exactly as docs/schemas/context.schema.json
-- in erp-agent-prototype expects.
-- =============================================================================

CREATE TABLE IF NOT EXISTS roles (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id   TEXT NOT NULL REFERENCES tenants(id),
    name        TEXT NOT NULL,
    is_core     BOOLEAN NOT NULL DEFAULT false,
    UNIQUE (tenant_id, name)
);

-- Make users.role extensible instead of hardcoded to student/faculty: a role
-- must be registered in `roles` for that tenant before a user can have it —
-- the same "validate against a fixed registry" pattern already used for UI
-- components, applied to roles. This is what lets an agent-created role
-- (e.g. ngo_coordinator) actually become usable by a real logged-in user
-- instead of being rejected by a 2-value CHECK constraint.
-- Backfill first so this is safe to re-run against the already-seeded
-- local core_erp database (every existing user's role becomes a core role
-- row for its tenant before the FK below is added).
INSERT INTO roles (tenant_id, name, is_core)
SELECT DISTINCT tenant_id, role, true FROM users
ON CONFLICT (tenant_id, name) DO NOTHING;

DO $$
BEGIN
    ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.table_constraints
        WHERE table_name = 'users' AND constraint_name = 'users_role_fkey'
    ) THEN
        ALTER TABLE users ADD CONSTRAINT users_role_fkey
            FOREIGN KEY (tenant_id, role) REFERENCES roles (tenant_id, name);
    END IF;
END $$;

CREATE TABLE IF NOT EXISTS role_permissions (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    role_id     UUID NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
    resource    TEXT NOT NULL,
    action      TEXT NOT NULL CHECK (action IN ('read','write','verify','delete')),
    scope       TEXT NOT NULL CHECK (scope IN ('own_records_only','assigned_org_only','tenant_wide'))
);

CREATE TABLE IF NOT EXISTS core_logic_functions (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name        TEXT NOT NULL UNIQUE,
    description TEXT,
    is_shared   BOOLEAN NOT NULL DEFAULT true
);

CREATE TABLE IF NOT EXISTS tenant_logic_overrides (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       TEXT NOT NULL REFERENCES tenants(id),
    function_name   TEXT NOT NULL REFERENCES core_logic_functions(name),
    override_code   TEXT NOT NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, function_name)
);

-- Tracks the versioned, approved spec of extra tables a tenant has added.
-- The tables themselves physically live in Postgres schema "<tenant_id>_ext".
CREATE TABLE IF NOT EXISTS tenant_extension_schema_versions (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id    TEXT NOT NULL REFERENCES tenants(id),
    version      INT  NOT NULL DEFAULT 1,
    schema_spec  JSONB NOT NULL,
    status       TEXT NOT NULL DEFAULT 'draft_preview'
                 CHECK (status IN ('draft_preview','live','superseded','rolled_back')),
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, version)
);

CREATE TABLE IF NOT EXISTS tenant_ui_spec_versions (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id   TEXT NOT NULL REFERENCES tenants(id),
    version     INT  NOT NULL DEFAULT 1,
    ui_spec     JSONB NOT NULL,
    status      TEXT NOT NULL DEFAULT 'draft_preview'
                CHECK (status IN ('draft_preview','live','superseded','rolled_back')),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, version)
);

CREATE TABLE IF NOT EXISTS component_registry (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    component_type          TEXT NOT NULL UNIQUE,
    required_props          JSONB NOT NULL,
    allowed_bindings_shape  TEXT NOT NULL,
    description             TEXT
);

CREATE TABLE IF NOT EXISTS changeset_history (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id         TEXT NOT NULL REFERENCES tenants(id),
    ordered_changeset JSONB NOT NULL,
    overall_result    TEXT CHECK (overall_result IN ('pass','fail','pending','rolled_back')),
    created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Records which "<tenant_id>_ext" Postgres schemas have actually been
-- created and applied — sandbox vs live are tracked separately, mirroring
-- the two databases (core_erp vs core_erp_sandbox).
CREATE TABLE IF NOT EXISTS applied_tenant_schemas (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id     TEXT NOT NULL REFERENCES tenants(id),
    schema_name   TEXT NOT NULL,
    applied_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    is_sandbox    BOOLEAN NOT NULL DEFAULT false,
    UNIQUE (tenant_id, schema_name, is_sandbox)
);
