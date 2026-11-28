-- ==============================================================================
-- DOCTOR PYME • MIGRACIÓN 004: ARQUITECTURA SAAS DE 2 NIVELES
-- Nivel 1: Super Admin (Planes, Empresas y Feature Flags por Módulo/Sub-opción)
-- Nivel 2: Usuarios de Empresa, Roles y Permisos Granulares (Ver / Editar / Admin)
-- Motor: PostgreSQL 16 con Row-Level Security (RLS) estricto por company_id.
-- ==============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ------------------------------------------------------------------------------
-- 1. TIPOS ENUMERADOS
-- ------------------------------------------------------------------------------
DO $$ BEGIN
  CREATE TYPE saas_company_status_enum AS ENUM ('ACTIVA', 'SUSPENDIDA');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE saas_module_key_enum AS ENUM (
    'personas',
    'sgsst',
    'minero_ambiental',
    'documentos',
    'auditoria'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE saas_user_role_enum AS ENUM (
    'super_admin',
    'company_admin',
    'coordinator',
    'worker',
    'auditor'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ------------------------------------------------------------------------------
-- 2. TABLA: plans (Catálogo de planes SaaS y módulos incluidos por defecto)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS plans (
  id VARCHAR(64) PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  default_modules JSONB NOT NULL DEFAULT '[]'::jsonb,
  is_custom BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() AT TIME ZONE 'America/Bogota')
);

INSERT INTO plans (id, name, description, default_modules, is_custom)
VALUES
  (
    'plan-basico',
    'Básico',
    'Gestión esencial de Personas, SG-SST base y Gestor Documental para PYMES.',
    '[
      {"module_key":"personas","is_enabled":true,"sub_options_enabled":["perfil_empresa","directorio_trabajadores","formacion"]},
      {"module_key":"sgsst","is_enabled":true,"sub_options_enabled":["estandares_minimos","matriz_riesgos","plan_trabajo"]},
      {"module_key":"minero_ambiental","is_enabled":false,"sub_options_enabled":[]},
      {"module_key":"documentos","is_enabled":true,"sub_options_enabled":["gestion_documental"]},
      {"module_key":"auditoria","is_enabled":false,"sub_options_enabled":[]}
    ]'::jsonb,
    false
  ),
  (
    'plan-profesional',
    'Profesional',
    'Suite completa de Talento Humano, SG-SST integral, Documentos y Auditoría.',
    '[
      {"module_key":"personas","is_enabled":true,"sub_options_enabled":["perfil_empresa","procesos_cargos","herramientas_equipos","mantenimiento","formacion","directorio_trabajadores","copasst_ccl"]},
      {"module_key":"sgsst","is_enabled":true,"sub_options_enabled":["estandares_minimos","matriz_riesgos","plan_trabajo","presupuesto","registro_atel"]},
      {"module_key":"minero_ambiental","is_enabled":false,"sub_options_enabled":[]},
      {"module_key":"documentos","is_enabled":true,"sub_options_enabled":["gestion_documental","informes"]},
      {"module_key":"auditoria","is_enabled":true,"sub_options_enabled":["vista_auditor","repositorio_legal"]}
    ]'::jsonb,
    false
  ),
  (
    'plan-empresarial-minero',
    'Empresarial / Minero',
    'Todos los módulos de Doctor Pyme incluyendo FBM (ANM), RESPEL (IDEAM) y Compensación Ambiental (CAR).',
    '[
      {"module_key":"personas","is_enabled":true,"sub_options_enabled":["perfil_empresa","procesos_cargos","herramientas_equipos","mantenimiento","formacion","directorio_trabajadores","copasst_ccl"]},
      {"module_key":"sgsst","is_enabled":true,"sub_options_enabled":["estandares_minimos","matriz_riesgos","plan_trabajo","presupuesto","registro_atel"]},
      {"module_key":"minero_ambiental","is_enabled":true,"sub_options_enabled":["explotacion","personal_minero","contable_minero","respel","compensacion"]},
      {"module_key":"documentos","is_enabled":true,"sub_options_enabled":["gestion_documental","informes"]},
      {"module_key":"auditoria","is_enabled":true,"sub_options_enabled":["vista_auditor","repositorio_legal"]}
    ]'::jsonb,
    false
  ),
  (
    'plan-personalizado',
    'Personalizado',
    'Configuración a la medida definida módulo por módulo desde Super Admin.',
    '[]'::jsonb,
    true
  )
ON CONFLICT (id) DO NOTHING;

-- ------------------------------------------------------------------------------
-- 3. TABLA: companies (Extensión multi-empresa con plan_id y estado)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS companies (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(200) NOT NULL,
  nit VARCHAR(60) NOT NULL,
  logo_url TEXT NULL,
  contact_email VARCHAR(180) NULL,
  plan_id VARCHAR(64) NOT NULL DEFAULT 'plan-profesional' REFERENCES plans(id),
  status saas_company_status_enum NOT NULL DEFAULT 'ACTIVA',
  created_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() AT TIME ZONE 'America/Bogota'),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() AT TIME ZONE 'America/Bogota')
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_companies_nit ON companies (LOWER(nit));

-- ------------------------------------------------------------------------------
-- 4. TABLA: company_modules (Feature Flags por empresa y sub-opciones)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS company_modules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  module_key saas_module_key_enum NOT NULL,
  sub_options_enabled JSONB NOT NULL DEFAULT '[]'::jsonb,
  is_enabled BOOLEAN NOT NULL DEFAULT false,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() AT TIME ZONE 'America/Bogota'),
  CONSTRAINT uq_company_modules_company_key UNIQUE (company_id, module_key)
);

CREATE INDEX IF NOT EXISTS idx_company_modules_company ON company_modules (company_id);

-- ------------------------------------------------------------------------------
-- 5. TABLA: saas_users (Usuarios con company_id NULL si es Super Admin)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS saas_users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NULL REFERENCES companies(id) ON DELETE CASCADE,
  full_name VARCHAR(180) NOT NULL,
  document_id VARCHAR(60) NULL,
  job_title VARCHAR(140) NULL,
  email VARCHAR(180) NOT NULL,
  password_hash TEXT NOT NULL,
  role saas_user_role_enum NOT NULL DEFAULT 'coordinator',
  must_change_password BOOLEAN NOT NULL DEFAULT false,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() AT TIME ZONE 'America/Bogota'),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() AT TIME ZONE 'America/Bogota'),
  CONSTRAINT chk_super_admin_null_company CHECK (
    (role = 'super_admin' AND company_id IS NULL) OR
    (role <> 'super_admin' AND company_id IS NOT NULL)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_saas_users_email ON saas_users (LOWER(email));
CREATE INDEX IF NOT EXISTS idx_saas_users_company ON saas_users (company_id);

-- ------------------------------------------------------------------------------
-- 6. TABLA: user_permissions (Matriz granular por opción dentro de la empresa)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS user_permissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES saas_users(id) ON DELETE CASCADE,
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  module_key saas_module_key_enum NOT NULL,
  option_key VARCHAR(80) NOT NULL,
  can_view BOOLEAN NOT NULL DEFAULT false,
  can_edit BOOLEAN NOT NULL DEFAULT false,
  can_admin BOOLEAN NOT NULL DEFAULT false,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() AT TIME ZONE 'America/Bogota'),
  CONSTRAINT uq_user_permissions_scope UNIQUE (user_id, company_id, module_key, option_key)
);

CREATE INDEX IF NOT EXISTS idx_user_permissions_lookup
  ON user_permissions (company_id, user_id, module_key);

-- ------------------------------------------------------------------------------
-- 7. ROW-LEVEL SECURITY (RLS) ESTRICTO POR COMPANY_ID + BYPASS SUPER ADMIN
-- ------------------------------------------------------------------------------
DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOR tbl IN
    SELECT unnest(ARRAY[
      'company_modules',
      'saas_users',
      'user_permissions'
    ])
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('DROP POLICY IF EXISTS saas_tenant_isolation_policy ON %I;', tbl);
    EXECUTE format('
      CREATE POLICY saas_tenant_isolation_policy ON %I
      AS PERMISSIVE FOR ALL
      TO PUBLIC
      USING (
        current_setting(''app.is_super_admin'', true) = ''true''
        OR company_id = NULLIF(current_setting(''app.current_tenant_id'', true), '''')::uuid
      )
      WITH CHECK (
        current_setting(''app.is_super_admin'', true) = ''true''
        OR company_id = NULLIF(current_setting(''app.current_tenant_id'', true), '''')::uuid
      );
    ', tbl);
  END LOOP;
END $$;
