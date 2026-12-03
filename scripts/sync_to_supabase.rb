#!/usr/bin/env ruby
# frozen_string_literal: true

# =============================================================================
# DOCTOR PYME SG-SST - SCRIPT DE MIGRACIÓN Y VERIFICACIÓN INICIAL A SUPABASE
#
# Uso:
#   SUPABASE_URL="https://xxxx.supabase.co" \
#   SUPABASE_SERVICE_ROLE_KEY="eyJ..." \
#   ruby scripts/sync_to_supabase.rb [--all-audit] [--skip-uploads]
#
# Idempotente: puede ejecutarse varias veces sin duplicar datos ni archivos.
# =============================================================================

require 'json'
require 'digest'
require 'fileutils'
require_relative '../server_storage'
require_relative '../server_supabase'

ROOT_DIR = File.expand_path('..', __dir__)
DATA_DIR = ENV['DATA_DIR'] && !ENV['DATA_DIR'].strip.empty? ? File.expand_path(ENV['DATA_DIR']) : File.join(ROOT_DIR, 'data')
STORAGE_DIR = ENV['STORAGE_DIR'] && !ENV['STORAGE_DIR'].strip.empty? ? File.expand_path(ENV['STORAGE_DIR']) : File.join(DATA_DIR, 'storage')
UPLOADS_DIR = File.join(DATA_DIR, 'uploads')
DB_FILE = File.join(DATA_DIR, 'database.json')
AUDIT_FILE = File.join(DATA_DIR, 'audit_log.jsonl')
INDEX_FILE = File.join(DATA_DIR, 'files-index.json')

all_audit = ARGV.include?('--all-audit')
skip_uploads = ARGV.include?('--skip-uploads')

client = DoctorPyme::SupabaseBackupClient.new(start_worker: false)

unless client.enabled?
  warn '❌ Faltan variables de entorno: define SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY.'
  warn '   Ejemplo:'
  warn '   SUPABASE_URL="https://TU-PROYECTO.supabase.co" SUPABASE_SERVICE_ROLE_KEY="tu_service_role_key" ruby scripts/sync_to_supabase.rb'
  exit 1
end

puts "================================================================="
puts "☁️  MIGRACIÓN INICIAL DOCTOR PYME SG-SST → SUPABASE"
puts "    Proyecto : #{client.url}"
puts "    Bucket   : #{client.bucket}"
puts "    Origen   : #{DATA_DIR}"
puts "================================================================="

# 1. Prueba de conectividad y tablas
print "\n[1/5] Verificando conexión y tablas en Supabase... "
ping = client.ping!
unless ping[:ok]
  puts 'ERROR'
  warn "❌ No se pudo conectar con public.sg_sst_live_state: #{ping[:error]}"
  warn '   Asegúrate de ejecutar primero db/migrations/005_supabase_backup_storage.sql en Supabase SQL Editor.'
  exit 1
end
puts 'OK ✅'

# 2. Subir database.json + crear snapshot inicial protegido (pinned: true)
print "[2/5] Subiendo database.json y creando snapshot inicial protegido... "
unless File.exist?(DB_FILE)
  puts 'ERROR'
  warn "❌ No existe #{DB_FILE}"
  exit 1
end

raw_db = File.binread(DB_FILE)
local_sha = Digest::SHA256.hexdigest(raw_db)
sync_res = client.sync_state_now!(
  raw_db,
  source: 'initial_migration_script',
  force_snapshot: true,
  reason: 'initial_migration',
  pinned: true
)
unless sync_res[:ok]
  puts 'ERROR'
  warn "❌ Falló respaldo de database.json (#{sync_res[:stage]}): #{sync_res[:error]}"
  exit 1
end
puts "OK ✅ (#{sync_res[:raw_bytes]} B → #{sync_res[:compressed_bytes]} B, -#{sync_res[:savings_pct]}%, snapshot: #{sync_res[:snapshot_created]})"

# 3. Verificación round-trip bit-a-bit desde Supabase
print "[3/5] Verificando integridad SHA-256 (descarga de comprobación)... "
fetched = client.fetch_live_state
unless fetched[:ok] && Digest::SHA256.hexdigest(fetched[:json_bytes].to_s.b) == local_sha
  puts 'ERROR'
  warn "❌ La verificación de integridad falló: #{fetched[:error] || 'SHA-256 distinto'}"
  exit 1
end
puts "OK ✅ (SHA-256: #{local_sha[0, 16]}...)"

# 4. Migrar archivos deduplicados de storage/ + files-index.json
puts "\n[4/5] Sincronizando archivos optimizados (data/storage/) y legacy (data/uploads/)..."
storage_ok = 0
storage_err = 0
if File.exist?(INDEX_FILE)
  idx = JSON.parse(File.read(INDEX_FILE, encoding: 'UTF-8')) rescue {}
  files_map = idx['files'].is_a?(Hash) ? idx['files'] : {}
  blobs_map = idx['blobs'].is_a?(Hash) ? idx['blobs'] : {}
  files_map.each_value do |rec|
    blob = blobs_map[rec['blob_key']]
    next unless blob && blob['rel_path']

    abs_path = File.join(STORAGE_DIR, blob['rel_path'])
    next unless File.exist?(abs_path)

    r = client.sync_storage_file_now!(file_record: rec, blob: blob, abs_path: abs_path)
    if r[:ok]
      storage_ok += 1
    else
      storage_err += 1
      warn "   ⚠️ Falló #{rec['id']}: #{r[:error]}"
    end
  end
end
puts "   → Archivos deduplicados (storage/): #{storage_ok} subidos, #{storage_err} errores."

uploads_ok = 0
uploads_err = 0
if !skip_uploads && Dir.exist?(UPLOADS_DIR)
  Dir.glob(File.join(UPLOADS_DIR, '**', '*')).sort.each do |abs_path|
    next unless File.file?(abs_path)
    next if File.basename(abs_path).start_with?('.')

    rel = abs_path.sub("#{UPLOADS_DIR}/", '')
    r = client.sync_legacy_upload_now!(rel_path: rel, abs_path: abs_path)
    if r[:ok]
      uploads_ok += 1
    else
      uploads_err += 1
      warn "   ⚠️ Falló upload #{rel}: #{r[:error]}"
    end
  end
  puts "   → Archivos históricos (uploads/): #{uploads_ok} subidos, #{uploads_err} errores."
else
  puts '   → Uploads legacy omitidos.'
end

# 5. Replicar trazabilidad legal (audit_log.jsonl)
puts "\n[5/5] Replicando bitácora legal (data/audit_log.jsonl)..."
audit_ok = 0
audit_err = 0
if File.exist?(AUDIT_FILE)
  lines = File.readlines(AUDIT_FILE, encoding: 'UTF-8').map(&:strip).reject(&:empty?)
  selected = all_audit ? lines : lines.last(200)
  selected.each do |line|
    entry = JSON.parse(line) rescue nil
    next unless entry.is_a?(Hash)

    r = client.sync_audit_event_now!(entry)
    if r[:ok]
      audit_ok += 1
    else
      audit_err += 1
    end
  end
end
puts "   → Eventos de auditoría replicados: #{audit_ok} (#{audit_err} errores)."

puts "\n================================================================="
if storage_err == 0 && uploads_err == 0 && audit_err == 0
  puts '✅ MIGRACIÓN INICIAL A SUPABASE COMPLETADA 100% VERIFICADA'
else
  puts '⚠️  MIGRACIÓN COMPLETADA CON ADVERTENCIAS (revisa los mensajes arriba)'
end
puts "================================================================="
