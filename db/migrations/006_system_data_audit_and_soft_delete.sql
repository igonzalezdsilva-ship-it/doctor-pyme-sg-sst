-- =============================================================================
-- MIGRACIÓN 006: AUDITORÍA FORENSE DE DATOS (system_data_audit_log) Y SOFT DELETE
-- Doctor Pyme SG-SST — PostgreSQL / Supabase
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.system_data_audit_log (
  id                TEXT PRIMARY KEY,
  tenant_id         TEXT,
  table_name        TEXT NOT NULL,
  record_id         TEXT NOT NULL,
  action            TEXT NOT NULL, -- INSERT | UPDATE | SOFT_DELETE | RESTORE | NEW_YEAR_BLANK
  user_id           TEXT,
  payload_snapshot  JSONB DEFAULT '{}'::jsonb,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_system_data_audit_tenant_created
  ON public.system_data_audit_log (tenant_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_system_data_audit_table_record
  ON public.system_data_audit_log (table_name, record_id);

ALTER TABLE public.system_data_audit_log ENABLE ROW LEVEL SECURITY;

-- Permisos explícitos para service_role (compatible con llaves sb_secret_* de Supabase)
GRANT ALL ON TABLE public.system_data_audit_log TO service_role;

-- Soft Delete defensivo en tablas relacionales existentes (idempotente)
DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'sg_sst_files_index',
    'evidences',
    'documents',
    'work_plan_activities',
    'budget_items',
    'atel_records'
  ]
  LOOP
    IF EXISTS (
      SELECT 1 FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name = tbl
    ) THEN
      EXECUTE format('ALTER TABLE public.%I ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ DEFAULT NULL', tbl);
    END IF;
  END LOOP;
END $$;
