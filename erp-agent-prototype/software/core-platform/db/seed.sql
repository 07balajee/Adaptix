-- =============================================================================
-- ERP Prototype — Seed Data (college_b tenant, matching all fixtures)
-- Run AFTER schema.sql
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Tenant
-- ---------------------------------------------------------------------------
INSERT INTO tenants (id, name) VALUES
    ('college_b', 'College B')
ON CONFLICT (id) DO NOTHING;

-- ---------------------------------------------------------------------------
-- Core Logic Functions
-- ---------------------------------------------------------------------------
INSERT INTO core_logic_functions (name, description, is_shared) VALUES
    ('graduation_credit_calc', 'Calculates total graduation credits for a student', true),
    ('fee_calculation',        'Calculates total fees owed by a student',            true),
    ('gpa_calc',               'Calculates GPA from grades',                          true)
ON CONFLICT (name) DO NOTHING;

-- ---------------------------------------------------------------------------
-- Core Roles for college_b
-- ---------------------------------------------------------------------------
INSERT INTO roles (tenant_id, name, is_core) VALUES
    ('college_b', 'registrar', true),
    ('college_b', 'student',   true)
ON CONFLICT (tenant_id, name) DO NOTHING;

-- Registrar permissions
INSERT INTO role_permissions (role_id, resource, action, scope)
SELECT r.id, 'students', 'read',  'tenant_wide' FROM roles r WHERE r.tenant_id='college_b' AND r.name='registrar'
ON CONFLICT DO NOTHING;
INSERT INTO role_permissions (role_id, resource, action, scope)
SELECT r.id, 'students', 'write', 'tenant_wide' FROM roles r WHERE r.tenant_id='college_b' AND r.name='registrar'
ON CONFLICT DO NOTHING;

-- Student permissions
INSERT INTO role_permissions (role_id, resource, action, scope)
SELECT r.id, 'grades', 'read', 'own_records_only' FROM roles r WHERE r.tenant_id='college_b' AND r.name='student'
ON CONFLICT DO NOTHING;

-- ---------------------------------------------------------------------------
-- Sample Students
-- ---------------------------------------------------------------------------
INSERT INTO students (id, tenant_id, name, enrollment_year) VALUES
    ('00000000-0000-0000-0000-000000000001', 'college_b', 'Alice Johnson',  2022),
    ('00000000-0000-0000-0000-000000000002', 'college_b', 'Bob Smith',      2022),
    ('00000000-0000-0000-0000-000000000003', 'college_b', 'Carol Williams', 2023),
    ('00000000-0000-0000-0000-000000000004', 'college_b', 'David Brown',    2023),
    ('00000000-0000-0000-0000-000000000005', 'college_b', 'Emma Davis',     2021)
ON CONFLICT (id) DO NOTHING;

-- ---------------------------------------------------------------------------
-- Sample Courses
-- ---------------------------------------------------------------------------
INSERT INTO courses (id, tenant_id, code, name, credits) VALUES
    ('10000000-0000-0000-0000-000000000001', 'college_b', 'CS101',  'Intro to CS',         3.0),
    ('10000000-0000-0000-0000-000000000002', 'college_b', 'MATH201','Calculus II',          4.0),
    ('10000000-0000-0000-0000-000000000003', 'college_b', 'ENG101', 'English Composition',  3.0)
ON CONFLICT (id) DO NOTHING;

-- ---------------------------------------------------------------------------
-- Sample Grades
-- ---------------------------------------------------------------------------
INSERT INTO grades (tenant_id, student_id, course_id, semester, grade, credits) VALUES
    ('college_b','00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001',1,'A',3.0),
    ('college_b','00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000002',1,'B',4.0),
    ('college_b','00000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001',1,'B+',3.0),
    ('college_b','00000000-0000-0000-0000-000000000003','10000000-0000-0000-0000-000000000003',1,'A-',3.0),
    ('college_b','00000000-0000-0000-0000-000000000004','10000000-0000-0000-0000-000000000002',1,'C+',4.0),
    ('college_b','00000000-0000-0000-0000-000000000005','10000000-0000-0000-0000-000000000001',1,'A',3.0),
    ('college_b','00000000-0000-0000-0000-000000000005','10000000-0000-0000-0000-000000000002',2,'A-',4.0)
ON CONFLICT DO NOTHING;

-- ---------------------------------------------------------------------------
-- Tenant Extension Schema — live version for college_b (fee_subject_combinations)
-- ---------------------------------------------------------------------------
INSERT INTO tenant_extension_schema_versions (tenant_id, version, schema_spec, status) VALUES (
    'college_b',
    1,
    '[
      {
        "name": "fee_subject_combinations",
        "scope": "tenant_extension",
        "fields": [
          {"name": "student_id",        "type": "uuid_ref",  "nullable": false},
          {"name": "combination_code",  "type": "string",    "nullable": false}
        ]
      }
    ]'::jsonb,
    'live'
) ON CONFLICT (tenant_id, version) DO NOTHING;

-- ---------------------------------------------------------------------------
-- Tenant UI Spec — live version for college_b
-- ---------------------------------------------------------------------------
INSERT INTO tenant_ui_spec_versions (tenant_id, version, ui_spec, status) VALUES (
    'college_b',
    1,
    '{
      "views": [
        {
          "name": "student_dashboard",
          "components": [
            {
              "component_type": "StatCard",
              "view": "student_dashboard",
              "bindings": ["grades.credits"],
              "props": {"title": "Total Credits"}
            }
          ]
        }
      ]
    }'::jsonb,
    'live'
) ON CONFLICT (tenant_id, version) DO NOTHING;

-- ---------------------------------------------------------------------------
-- Component Registry (mirrors component_registry.json)
-- ---------------------------------------------------------------------------
INSERT INTO component_registry (component_type, required_props, allowed_bindings_shape, description) VALUES
    ('DataTable',     '["title","columns"]'::jsonb,              'table.field[]', 'Paginated sortable table'),
    ('StatCard',      '["title"]'::jsonb,                        'table.field[]', 'Summary stat card with aggregation'),
    ('Form',          '["title","submit_action"]'::jsonb,        'table.field[]', 'Data-entry form'),
    ('ApprovalQueue', '["role_required"]'::jsonb,                'table.field[]', 'Review queue for role-gated approval'),
    ('ComputedField', '["label","function_ref"]'::jsonb,         'table.field[]', 'Derived value from a logic function'),
    ('Chart',         '["title","chart_type"]'::jsonb,           'table.field[]', 'Bar/line/pie chart'),
    ('KanbanView',    '["title","status_field"]'::jsonb,         'table.field[]', 'Kanban board grouped by status enum')
ON CONFLICT (component_type) DO NOTHING;
