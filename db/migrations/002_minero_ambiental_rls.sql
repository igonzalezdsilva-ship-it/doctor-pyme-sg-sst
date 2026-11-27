-- ==============================================================================
-- DOCTOR PYME • MIGRACIÓN 002: MÓDULO MINERO AMBIENTAL (FBM - ANM & RESPEL)
-- Normativa: Formato Básico Minero (ANM Colombia), Decreto 1076 de 2015,
--            Resolución 1362 de 2007 (IDEAM - Registro de Generadores RESPEL).
-- Motor: PostgreSQL 16 con aislamiento estricto Row-Level Security (RLS).
-- ==============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ------------------------------------------------------------------------------
-- 1. ACTIVACIÓN CONDICIONAL POR EMPRESA EN TENANTS
-- ------------------------------------------------------------------------------
ALTER TABLE tenants
  ADD COLUMN IF NOT EXISTS has_mining_license BOOLEAN NOT NULL DEFAULT false;

-- ------------------------------------------------------------------------------
-- 2. TIPOS ENUMERADOS DEL MÓDULO MINERO AMBIENTAL
-- ------------------------------------------------------------------------------
DO $$ BEGIN
  CREATE TYPE mining_area_enum AS ENUM ('EXPLOTACION', 'OPERACION', 'MANTENIMIENTO', 'ADMINISTRACION');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE mining_gender_enum AS ENUM ('HOMBRE', 'MUJER');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE mining_contract_category_enum AS ENUM (
    'PERMANENTE', 'TEMPORAL', 'CONTRATISTA_EXTERNO', 'SENA_LECTIVA', 'SENA_PRODUCTIVA'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE mining_role_group_enum AS ENUM ('DIRECTIVO_ADMINISTRATIVO', 'OPERARIO_OBRERO');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE mining_origin_region_enum AS ENUM (
    'BOGOTA_DC', 'OTROS_MUN_CUNDINAMARCA', 'OTROS_DEPARTAMENTOS', 'EXTRANJERO'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE mining_suspension_cause_enum AS ENUM (
    'NINGUNA',
    'ACCIDENTE_MINERO',
    'CARENCIA_MANO_OBRA',
    'CONDICIONES_MERCADO',
    'DISOLUCION_PERSONA_JURIDICA',
    'HUELGA_CONTRATO_MINERO',
    'INCAPACIDAD_FINANCIERA',
    'ORDEN_PUBLICO',
    'ORDENADA_AUTORIDAD_AMBIENTAL',
    'ORDENADA_AUTORIDAD_MINERA',
    'NO_APLICA'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE mining_absence_type_enum AS ENUM (
    'INCAPACIDAD_GENERAL',
    'INCAPACIDAD_ENFERMEDAD_LABORAL',
    'INCAPACIDAD_ACCIDENTE_TRABAJO',
    'AUSENCIA_TRABAJADOR'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE mining_accounting_block_enum AS ENUM ('RECURSOS_COMBUSTIBLE', 'SST');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE mining_concept_category_enum AS ENUM (
    -- RECURSOS_COMBUSTIBLE
    'CARBON_MINERAL',
    'ACPM',
    'GASOLINA',
    'ENERGIA_ELECTRICA',
    'GAS_NATURAL',
    'AGUA',
    'CONSTRUCCION_MANTENIMIENTO',
    -- SST
    'DOTACION',
    'EPP',
    'PLAN_EMERGENCIAS',
    'SENALIZACION',
    'EXAMENES_MEDICOS',
    'CAPACITACION_CERTIFICACIONES',
    'MEDICIONES_HIGIENICAS_AMBIENTALES',
    'MANTENIMIENTO_EQUIPOS_SEGURIDAD',
    'ASESORIA_AUDITORIA_SST',
    'MEDICINA_PREVENTIVA_PVE',
    'INSUMOS_SEGURIDAD_INDUSTRIAL',
    'OTROS_SST'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE mining_respel_status_enum AS ENUM ('ALMACENADO', 'ENTREGADO_GESTOR_AUTORIZADO');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ------------------------------------------------------------------------------
-- 3. TABLA 1: mining_exploitation_monthly (Menú 1: Explotación)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS mining_exploitation_monthly (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  period_year INT NOT NULL CHECK (period_year BETWEEN 2000 AND 2100),
  period_month INT NOT NULL CHECK (period_month BETWEEN 1 AND 12),
  raw_clay_sold_tons NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (raw_clay_sold_tons >= 0),
  raw_clay_production_tons NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (raw_clay_production_tons >= 0),
  total_raw_clay_tons NUMERIC(12,2) GENERATED ALWAYS AS (raw_clay_sold_tons + raw_clay_production_tons) STORED,
  sterile_volume_m3 NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (sterile_volume_m3 >= 0),
  benefit_production_tons NUMERIC(12,2) NULL CHECK (benefit_production_tons IS NULL OR benefit_production_tons >= 0),
  transformation_production_tons NUMERIC(12,2) NULL CHECK (transformation_production_tons IS NULL OR transformation_production_tons >= 0),
  observations TEXT,
  updated_by UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() AT TIME ZONE 'America/Bogota'),
  CONSTRAINT uq_mining_exploitation_tenant_period UNIQUE (tenant_id, period_year, period_month)
);

CREATE INDEX IF NOT EXISTS idx_mining_exploitation_period
  ON mining_exploitation_monthly (tenant_id, period_year, period_month);

-- ------------------------------------------------------------------------------
-- 4. TABLA 2: mining_annual_fbm_metadata (Cierre Anual FBM Hojas C.1 y B.3)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS mining_annual_fbm_metadata (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  period_year INT NOT NULL CHECK (period_year BETWEEN 2000 AND 2100),
  initial_clay_stockpile_tons NUMERIC(12,2) NOT NULL DEFAULT 0,
  final_clay_stockpile_tons NUMERIC(12,2) NOT NULL DEFAULT 0,
  benefit_initial_inv_tons NUMERIC(12,2) NOT NULL DEFAULT 0,
  benefit_final_inv_tons NUMERIC(12,2) NOT NULL DEFAULT 0,
  transformation_initial_inv_tons NUMERIC(12,2) NOT NULL DEFAULT 0,
  transformation_final_inv_tons NUMERIC(12,2) NOT NULL DEFAULT 0,
  max_monthly_plant_capacity_tons NUMERIC(12,2) NOT NULL DEFAULT 0,
  clay_buyer_companies TEXT,
  avg_unit_sale_price NUMERIC(14,2) NOT NULL DEFAULT 0,
  construction_goal_score_1_10 INT NULL CHECK (construction_goal_score_1_10 IS NULL OR construction_goal_score_1_10 BETWEEN 1 AND 10),
  updated_by UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() AT TIME ZONE 'America/Bogota'),
  CONSTRAINT uq_mining_annual_fbm_tenant_year UNIQUE (tenant_id, period_year)
);

CREATE INDEX IF NOT EXISTS idx_mining_annual_fbm_year
  ON mining_annual_fbm_metadata (tenant_id, period_year);

-- ------------------------------------------------------------------------------
-- 5. TABLA 3: mining_payroll_imports y mining_payroll_employees_monthly
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS mining_payroll_imports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  period_year INT NOT NULL CHECK (period_year BETWEEN 2000 AND 2100),
  period_month INT NOT NULL CHECK (period_month BETWEEN 1 AND 12),
  file_name VARCHAR(255) NOT NULL,
  file_s3_key TEXT NOT NULL,
  total_rows INT NOT NULL DEFAULT 0,
  uploaded_by UUID REFERENCES users(id) ON DELETE SET NULL,
  uploaded_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() AT TIME ZONE 'America/Bogota')
);

CREATE INDEX IF NOT EXISTS idx_mining_payroll_imports_period
  ON mining_payroll_imports (tenant_id, period_year, period_month);

CREATE TABLE IF NOT EXISTS mining_payroll_employees_monthly (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  import_id UUID REFERENCES mining_payroll_imports(id) ON DELETE SET NULL,
  period_year INT NOT NULL CHECK (period_year BETWEEN 2000 AND 2100),
  period_month INT NOT NULL CHECK (period_month BETWEEN 1 AND 12),
  employee_full_name VARCHAR(255) NOT NULL,
  document_id VARCHAR(60) NOT NULL,
  mining_area mining_area_enum NOT NULL DEFAULT 'OPERACION',
  gender mining_gender_enum NOT NULL DEFAULT 'HOMBRE',
  contract_category mining_contract_category_enum NOT NULL DEFAULT 'PERMANENTE',
  role_group mining_role_group_enum NOT NULL DEFAULT 'OPERARIO_OBRERO',
  origin_region mining_origin_region_enum NULL,
  in_social_security_pila BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() AT TIME ZONE 'America/Bogota'),
  CONSTRAINT uq_mining_payroll_emp_period UNIQUE (tenant_id, period_year, period_month, document_id)
);

CREATE INDEX IF NOT EXISTS idx_mining_payroll_emp_period
  ON mining_payroll_employees_monthly (tenant_id, period_year, period_month);

-- ------------------------------------------------------------------------------
-- 6. TABLA 4: mining_workforce_monthly_summary
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS mining_workforce_monthly_summary (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  period_year INT NOT NULL CHECK (period_year BETWEEN 2000 AND 2100),
  period_month INT NOT NULL CHECK (period_month BETWEEN 1 AND 12),
  worked_days_month INT NOT NULL DEFAULT 0 CHECK (worked_days_month BETWEEN 0 AND 31),
  workers_per_day_shift INT NOT NULL DEFAULT 0 CHECK (workers_per_day_shift >= 0),
  suspended_days INT NOT NULL DEFAULT 0 CHECK (suspended_days BETWEEN 0 AND 31),
  suspension_cause mining_suspension_cause_enum NOT NULL DEFAULT 'NINGUNA',
  pila_general_salud_count INT NOT NULL DEFAULT 0,
  pila_general_pension_count INT NOT NULL DEFAULT 0,
  pila_general_arl_count INT NOT NULL DEFAULT 0,
  active_contractors_count INT NOT NULL DEFAULT 0,
  pila_contractors_salud_count INT NOT NULL DEFAULT 0,
  pila_contractors_pension_count INT NOT NULL DEFAULT 0,
  pila_contractors_arl_count INT NOT NULL DEFAULT 0,
  pila_support_file_s3_key TEXT NULL,
  accidents_count INT NOT NULL DEFAULT 0,
  near_misses_count INT NOT NULL DEFAULT 0,
  fatality_lost_days INT NOT NULL DEFAULT 0,
  accidents_by_cause_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_by UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() AT TIME ZONE 'America/Bogota'),
  CONSTRAINT uq_mining_workforce_summary_period UNIQUE (tenant_id, period_year, period_month)
);

CREATE INDEX IF NOT EXISTS idx_mining_workforce_summary_period
  ON mining_workforce_monthly_summary (tenant_id, period_year, period_month);

-- ------------------------------------------------------------------------------
-- 7. TABLA 5: mining_employee_absences_monthly
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS mining_employee_absences_monthly (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  period_year INT NOT NULL CHECK (period_year BETWEEN 2000 AND 2100),
  period_month INT NOT NULL CHECK (period_month BETWEEN 1 AND 12),
  payroll_employee_id UUID NOT NULL REFERENCES mining_payroll_employees_monthly(id) ON DELETE CASCADE,
  absence_type mining_absence_type_enum NOT NULL,
  days_absent NUMERIC(5,1) NOT NULL CHECK (days_absent > 0),
  start_date DATE NULL,
  end_date DATE NULL,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() AT TIME ZONE 'America/Bogota')
);

CREATE INDEX IF NOT EXISTS idx_mining_absences_period
  ON mining_employee_absences_monthly (tenant_id, period_year, period_month);

-- ------------------------------------------------------------------------------
-- 8. TABLA 6: mining_accounting_invoices (Menú 3: Contable)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS mining_accounting_invoices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  period_year INT NOT NULL CHECK (period_year BETWEEN 2000 AND 2100),
  period_month INT NOT NULL CHECK (period_month BETWEEN 1 AND 12),
  accounting_block mining_accounting_block_enum NOT NULL,
  reception_or_purchase_date DATE NOT NULL,
  invoice_number VARCHAR(100) NULL,
  supplier_name VARCHAR(255) NULL,
  concept_category mining_concept_category_enum NOT NULL,
  item_detail_concept VARCHAR(255) NOT NULL,
  unit_of_measure VARCHAR(50) NOT NULL,
  quantity NUMERIC(12,2) NOT NULL DEFAULT 1 CHECK (quantity >= 0),
  unit_value NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (unit_value >= 0),
  total_value NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (total_value >= 0),
  intervention_location VARCHAR(255) NULL,
  intervention_area_m2 NUMERIC(12,2) NULL,
  invoice_file_s3_key TEXT NOT NULL,
  invoice_file_name VARCHAR(255) NOT NULL,
  invoice_mime_type VARCHAR(120) NOT NULL,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() AT TIME ZONE 'America/Bogota')
);

CREATE INDEX IF NOT EXISTS idx_mining_invoices_period
  ON mining_accounting_invoices (tenant_id, period_year, period_month, accounting_block);

-- ------------------------------------------------------------------------------
-- 9. TABLA 7: mining_respel_catalog (Catálogo Extensible RESPEL por Tenant)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS mining_respel_catalog (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  waste_name VARCHAR(180) NOT NULL,
  respel_code VARCHAR(80) NULL,
  default_unit_label VARCHAR(60) NOT NULL DEFAULT 'Unidades',
  is_system_default BOOLEAN NOT NULL DEFAULT false,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() AT TIME ZONE 'America/Bogota')
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_mining_respel_catalog_tenant_name
  ON mining_respel_catalog (tenant_id, LOWER(waste_name));

-- Seed idempotente de los 7 residuos peligrosos oficiales al activar licencia minera
CREATE OR REPLACE FUNCTION seed_mining_respel_catalog(p_tenant_id UUID)
RETURNS VOID AS $$
BEGIN
  INSERT INTO mining_respel_catalog (tenant_id, waste_name, respel_code, default_unit_label, is_system_default)
  VALUES
    (p_tenant_id, 'Aceite',              'Y8 - Aceites usados',                                                   'Galones',  true),
    (p_tenant_id, 'Biológicos',          'Y1 - Residuos biosanitarios / biológicos',                              'Bolsas',   true),
    (p_tenant_id, 'Filtros ACPM',        'Y9 / Y8 - Filtros contaminados con hidrocarburos',                      'Filtros',  true),
    (p_tenant_id, 'Material con HC',     'Y9 - Estopas, trapos y materiales contaminados con hidrocarburos',      'Bolsas',   true),
    (p_tenant_id, 'Tierra con HC',       'Y9 - Suelo/tierra contaminada con hidrocarburos',                       'Canecas',  true),
    (p_tenant_id, 'Baterías',            'Y31 / A1160 - Baterías plomo-ácido / pilas',                            'Unidades', true),
    (p_tenant_id, 'Residuos de pintura', 'Y12 - Residuos de tintas, colorantes, pigmentos, pinturas y lacas',     'Canecas',  true)
  ON CONFLICT (tenant_id, LOWER(waste_name)) DO NOTHING;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION trg_fn_seed_respel_on_mining_license()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.has_mining_license = true AND (TG_OP = 'INSERT' OR COALESCE(OLD.has_mining_license, false) = false) THEN
    PERFORM seed_mining_respel_catalog(NEW.id);
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_seed_respel_on_mining_license ON tenants;
CREATE TRIGGER trg_seed_respel_on_mining_license
AFTER INSERT OR UPDATE OF has_mining_license ON tenants
FOR EACH ROW EXECUTE FUNCTION trg_fn_seed_respel_on_mining_license();

-- ------------------------------------------------------------------------------
-- 10. TABLA 8: mining_respel_records_monthly (Registros Mensuales RESPEL)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS mining_respel_records_monthly (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  period_year INT NOT NULL CHECK (period_year BETWEEN 2000 AND 2100),
  period_month INT NOT NULL CHECK (period_month BETWEEN 1 AND 12),
  waste_catalog_id UUID NOT NULL REFERENCES mining_respel_catalog(id) ON DELETE RESTRICT,
  storage_date DATE NOT NULL,
  volume_m3 NUMERIC(12,3) NOT NULL CHECK (volume_m3 >= 0),
  weight_kg NUMERIC(12,2) NOT NULL CHECK (weight_kg >= 0),
  quantity_generated NUMERIC(12,2) NOT NULL CHECK (quantity_generated >= 0),
  quantity_unit VARCHAR(60) NULL,
  disposal_status mining_respel_status_enum NOT NULL DEFAULT 'ALMACENADO',
  certificate_s3_key TEXT NULL,
  observations TEXT NULL,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() AT TIME ZONE 'America/Bogota')
);

CREATE INDEX IF NOT EXISTS idx_mining_respel_records_period
  ON mining_respel_records_monthly (tenant_id, period_year, period_month);

-- ------------------------------------------------------------------------------
-- 11. ROW-LEVEL SECURITY (RLS) ESTRICTO POR TENANT_ID EN TODAS LAS TABLAS
-- ------------------------------------------------------------------------------
DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOR tbl IN
    SELECT unnest(ARRAY[
      'mining_exploitation_monthly',
      'mining_annual_fbm_metadata',
      'mining_payroll_imports',
      'mining_payroll_employees_monthly',
      'mining_workforce_monthly_summary',
      'mining_employee_absences_monthly',
      'mining_accounting_invoices',
      'mining_respel_catalog',
      'mining_respel_records_monthly'
    ])
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation_policy ON %I;', tbl);
    EXECUTE format('
      CREATE POLICY tenant_isolation_policy ON %I
      AS PERMISSIVE FOR ALL
      TO PUBLIC
      USING (tenant_id = NULLIF(current_setting(''app.current_tenant_id'', true), '''')::uuid)
      WITH CHECK (tenant_id = NULLIF(current_setting(''app.current_tenant_id'', true), '''')::uuid);
    ', tbl);
  END LOOP;
END $$;
