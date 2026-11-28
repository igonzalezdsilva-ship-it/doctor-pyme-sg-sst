-- ==============================================================================
-- DOCTOR PYME • MIGRACIÓN 003: MÓDULO COMPENSACIÓN AMBIENTAL (OPCIÓN 5)
-- Plan de Compensación Ambiental 2026 (DOC-AMB-001) - AUTO DRBC No. 01216000434 CAR
-- Motor: PostgreSQL 16 con aislamiento estricto Row-Level Security (RLS).
-- ==============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ------------------------------------------------------------------------------
-- 1. TIPO ENUMERADO DE ESTADO FITOSANITARIO
-- ------------------------------------------------------------------------------
DO $$ BEGIN
  CREATE TYPE compensacion_estado_fitosanitario_enum AS ENUM (
    'SANO',
    'OBSERVACION',
    'PLAGA_ENFERMEDAD',
    'MUERTO',
    'REPUESTO'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ------------------------------------------------------------------------------
-- 2. TABLA: compensacion_especies (Catálogo de especies nativas y metas CAR)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS compensacion_especies (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  especie_comun VARCHAR(120) NOT NULL,
  especie_cientifica VARCHAR(180) NOT NULL,
  prefijo_codigo VARCHAR(16) NOT NULL DEFAULT 'ARB',
  meta_individuos INT NOT NULL DEFAULT 0 CHECK (meta_individuos >= 0),
  es_base_plan BOOLEAN NOT NULL DEFAULT false,
  activo BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() AT TIME ZONE 'America/Bogota')
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_compensacion_especies_tenant_nombre
  ON compensacion_especies (tenant_id, LOWER(especie_comun));

-- Seed idempotente de las 5 especies nativas oficiales (Meta total = 400 árboles)
CREATE OR REPLACE FUNCTION seed_compensacion_especies(p_tenant_id UUID)
RETURNS VOID AS $$
BEGIN
  INSERT INTO compensacion_especies (tenant_id, especie_comun, especie_cientifica, prefijo_codigo, meta_individuos, es_base_plan)
  VALUES
    (p_tenant_id, 'Chilco',  'Baccharis macrantha', 'CHI', 100, true),
    (p_tenant_id, 'Hayuelo', 'Dodonaea viscosa',    'HAY',  90, true),
    (p_tenant_id, 'Chicalá', 'Tecoma stans',        'CHC',  80, true),
    (p_tenant_id, 'Aliso',   'Alnus acuminata',     'ALI',  80, true),
    (p_tenant_id, 'Chilca',  'Baccharis latifolia', 'CHL',  50, true)
  ON CONFLICT (tenant_id, LOWER(especie_comun)) DO NOTHING;
END;
$$ LANGUAGE plpgsql;

-- ------------------------------------------------------------------------------
-- 3. TABLA: compensacion_individuos (Inventario individual de árboles)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS compensacion_individuos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  codificacion VARCHAR(60) NOT NULL,
  especie_comun VARCHAR(120) NOT NULL,
  especie_cientifica VARCHAR(180) NOT NULL,
  fecha_siembra DATE NOT NULL,
  estado_fitosanitario compensacion_estado_fitosanitario_enum NOT NULL DEFAULT 'SANO',
  altura_inicial NUMERIC(8,2) NOT NULL DEFAULT 0 CHECK (altura_inicial >= 0),
  altura_actual NUMERIC(8,2) NOT NULL DEFAULT 0 CHECK (altura_actual >= 0),
  foto_principal_url TEXT NULL,
  estado_reposicion BOOLEAN NOT NULL DEFAULT false,
  observaciones TEXT NULL,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() AT TIME ZONE 'America/Bogota'),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() AT TIME ZONE 'America/Bogota')
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_compensacion_individuos_tenant_codigo
  ON compensacion_individuos (tenant_id, LOWER(codificacion));

CREATE INDEX IF NOT EXISTS idx_compensacion_individuos_filtros
  ON compensacion_individuos (tenant_id, especie_comun, estado_fitosanitario, fecha_siembra);

-- ------------------------------------------------------------------------------
-- 4. TABLA: compensacion_bitacora (Seguimiento cronológico y evidencias CAR)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS compensacion_bitacora (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  individuo_id UUID NOT NULL REFERENCES compensacion_individuos(id) ON DELETE CASCADE,
  fecha_actividad DATE NOT NULL,
  responsable VARCHAR(180) NOT NULL,
  estado_fitosanitario compensacion_estado_fitosanitario_enum NOT NULL DEFAULT 'SANO',
  fertilizacion_aplicada BOOLEAN NOT NULL DEFAULT false,
  fertilizacion_detalle TEXT NULL,
  control_maleza BOOLEAN NOT NULL DEFAULT false,
  control_maleza_tipo VARCHAR(60) NULL,
  control_maleza_detalle TEXT NULL,
  podas BOOLEAN NOT NULL DEFAULT false,
  podas_tipo VARCHAR(60) NULL,
  podas_detalle TEXT NULL,
  riegos BOOLEAN NOT NULL DEFAULT false,
  riegos_detalle TEXT NULL,
  altura_registrada NUMERIC(8,2) NULL CHECK (altura_registrada IS NULL OR altura_registrada >= 0),
  es_reposicion BOOLEAN NOT NULL DEFAULT false,
  observaciones TEXT NULL,
  fotos_urls JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() AT TIME ZONE 'America/Bogota')
);

CREATE INDEX IF NOT EXISTS idx_compensacion_bitacora_individuo_fecha
  ON compensacion_bitacora (tenant_id, individuo_id, fecha_actividad DESC);

-- ------------------------------------------------------------------------------
-- 5. ROW-LEVEL SECURITY (RLS) ESTRICTO POR TENANT_ID
-- ------------------------------------------------------------------------------
DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOR tbl IN
    SELECT unnest(ARRAY[
      'compensacion_especies',
      'compensacion_individuos',
      'compensacion_bitacora'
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
