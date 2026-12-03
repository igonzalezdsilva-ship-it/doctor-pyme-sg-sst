-- ==============================================================================
-- DOCTOR PYME SG-SST • ESQUEMA INICIAL DE RESPALDO Y ALMACENAMIENTO EN SUPABASE
-- Migración: 005_supabase_backup_storage.sql
--
-- Propósito:
--   Iniciar desde 0 en un proyecto nuevo de Supabase garantizando CERO PÉRDIDA
--   de datos desde el primer registro cargado:
--     1) Estado maestro en vivo comprimido (PostgreSQL + Storage) con SHA-256
--     2) Historial inmutable de snapshots (rollback + protección de hitos)
--     3) Trazabilidad legal Append-Only (Decreto 1072 / Ley 527)
--     4) Índice de archivos multimedia optimizados + Bucket privado en Storage
--
-- Cómo ejecutar:
--   Copiar y ejecutar este archivo completo en Supabase → SQL Editor → Run.
--   Es 100% idempotente (puede ejecutarse varias veces sin dañar datos).
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. ESTADO MAESTRO EN TIEMPO REAL (Doble redundancia: Postgres + Storage)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.sg_sst_live_state (
  id                 TEXT PRIMARY KEY DEFAULT 'primary',
  sha256             TEXT NOT NULL,
  raw_bytes          BIGINT NOT NULL DEFAULT 0,
  compressed_bytes   BIGINT NOT NULL DEFAULT 0,
  savings_pct        INTEGER NOT NULL DEFAULT 0,
  total_empresas     INTEGER NOT NULL DEFAULT 0,
  total_trabajadores INTEGER NOT NULL DEFAULT 0,
  total_evidencias   INTEGER NOT NULL DEFAULT 0,
  storage_path       TEXT,
  payload_gz_b64     TEXT NOT NULL,
  source             TEXT NOT NULL DEFAULT 'server',
  db_updated_at      TIMESTAMPTZ,
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE public.sg_sst_live_state IS
  'Estado vivo más reciente de Doctor Pyme SG-SST comprimido con GZIP-9 y validado por SHA-256.';

-- ------------------------------------------------------------------------------
-- 2. HISTORIAL VERSIONADO DE SNAPSHOTS (Puntos de restauración / Rollback)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.sg_sst_state_snapshots (
  id                 BIGSERIAL PRIMARY KEY,
  snapshot_name      TEXT UNIQUE NOT NULL,
  sha256             TEXT NOT NULL,
  raw_bytes          BIGINT NOT NULL DEFAULT 0,
  compressed_bytes   BIGINT NOT NULL DEFAULT 0,
  total_empresas     INTEGER NOT NULL DEFAULT 0,
  total_trabajadores INTEGER NOT NULL DEFAULT 0,
  storage_path       TEXT NOT NULL,
  reason             TEXT NOT NULL DEFAULT 'auto',
  pinned             BOOLEAN NOT NULL DEFAULT FALSE,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sg_sst_snapshots_created_at
  ON public.sg_sst_state_snapshots (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_sg_sst_snapshots_sha256
  ON public.sg_sst_state_snapshots (sha256);

COMMENT ON TABLE public.sg_sst_state_snapshots IS
  'Historial rotativo de respaldos .json.gz almacenados en Supabase Storage (los pinned nunca se purgan).';

-- ------------------------------------------------------------------------------
-- 3. BITÁCORA LEGAL INMUTABLE APPEND-ONLY (Decreto 1072 de 2015 / Ley 527)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.sg_sst_audit_log (
  id              BIGSERIAL PRIMARY KEY,
  event_hash      TEXT UNIQUE NOT NULL,
  event_timestamp TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  action          TEXT NOT NULL,
  company_id      TEXT,
  payload         JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sg_sst_audit_timestamp
  ON public.sg_sst_audit_log (event_timestamp DESC);

CREATE INDEX IF NOT EXISTS idx_sg_sst_audit_company_action
  ON public.sg_sst_audit_log (company_id, action);

CREATE OR REPLACE FUNCTION public.prevent_sg_sst_audit_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'sg_sst_audit_log es inmutable (Append-Only): UPDATE y DELETE están prohibidos.';
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_sg_sst_audit_update ON public.sg_sst_audit_log;
CREATE TRIGGER trg_prevent_sg_sst_audit_update
  BEFORE UPDATE OR DELETE ON public.sg_sst_audit_log
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_sg_sst_audit_mutation();

-- ------------------------------------------------------------------------------
-- 4. ÍNDICE DE ARCHIVOS Y SOPORTES DEDUPLICADOS (Espejo de files-index.json)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.sg_sst_storage_files (
  file_id          TEXT PRIMARY KEY,
  company_id       TEXT NOT NULL,
  blob_key         TEXT NOT NULL,
  sha256           TEXT NOT NULL,
  storage_path     TEXT NOT NULL,
  original_name    TEXT NOT NULL,
  stored_name      TEXT,
  mime_type        TEXT,
  category         TEXT,
  module_name      TEXT,
  storage_encoding TEXT NOT NULL DEFAULT 'identity',
  original_bytes   BIGINT NOT NULL DEFAULT 0,
  disk_bytes       BIGINT NOT NULL DEFAULT 0,
  deleted_at       TIMESTAMPTZ,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sg_sst_storage_company
  ON public.sg_sst_storage_files (company_id)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_sg_sst_storage_blob_key
  ON public.sg_sst_storage_files (blob_key)
  WHERE deleted_at IS NULL;

-- ------------------------------------------------------------------------------
-- 5. SEGURIDAD: ROW-LEVEL SECURITY (Bloqueo total a clientes públicos)
--    Solo el backend de Doctor Pyme con SUPABASE_SERVICE_ROLE_KEY puede operar.
-- ------------------------------------------------------------------------------
ALTER TABLE public.sg_sst_live_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sg_sst_state_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sg_sst_audit_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sg_sst_storage_files ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.sg_sst_live_state FROM anon, authenticated;
REVOKE ALL ON TABLE public.sg_sst_state_snapshots FROM anon, authenticated;
REVOKE ALL ON TABLE public.sg_sst_audit_log FROM anon, authenticated;
REVOKE ALL ON TABLE public.sg_sst_storage_files FROM anon, authenticated;

GRANT ALL ON TABLE public.sg_sst_live_state TO service_role;
GRANT ALL ON TABLE public.sg_sst_state_snapshots TO service_role;
GRANT ALL ON TABLE public.sg_sst_audit_log TO service_role;
GRANT ALL ON TABLE public.sg_sst_storage_files TO service_role;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO service_role;

-- ------------------------------------------------------------------------------
-- 6. BUCKET PRIVADO DE SUPABASE STORAGE (Soportes, firmas, PDFs y snapshots)
--    Límite por objeto: 50 MB (52428800 bytes). Privado (public = false).
-- ------------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit)
VALUES ('sg-sst-storage', 'sg-sst-storage', FALSE, 52428800)
ON CONFLICT (id) DO UPDATE
SET public = FALSE,
    file_size_limit = GREATEST(COALESCE(storage.buckets.file_size_limit, 0), 52428800);
