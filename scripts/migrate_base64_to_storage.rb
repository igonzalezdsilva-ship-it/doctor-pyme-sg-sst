#!/usr/bin/env ruby
# frozen_string_literal: true

# =============================================================================
# SCRIPT IDEMPOTENTE DE MIGRACIÓN BASE64 -> ALMACENAMIENTO DEDUPLICADO
# Uso:
#   DATA_DIR=/app/data ruby scripts/migrate_base64_to_storage.rb
#   ruby scripts/migrate_base64_to_storage.rb /ruta/a/data
# =============================================================================

require_relative '../server_storage'

data_dir = ARGV[0] || (ENV['DATA_DIR'] && !ENV['DATA_DIR'].strip.empty? ? ENV['DATA_DIR'] : File.expand_path('../data', __dir__))
backups_dir = ENV['BACKUPS_DIR'] && !ENV['BACKUPS_DIR'].strip.empty? ? ENV['BACKUPS_DIR'] : File.join(data_dir, 'backups')
storage_dir = ENV['STORAGE_DIR'] && !ENV['STORAGE_DIR'].strip.empty? ? ENV['STORAGE_DIR'] : File.join(data_dir, 'storage')
db_file = File.join(data_dir, 'database.json')
audit_file = File.join(data_dir, 'audit_log.jsonl')

engine = DoctorPyme::StorageEngine.new(
  data_dir: data_dir,
  storage_dir: storage_dir,
  backups_dir: backups_dir
)

puts "🔍 Analizando Base64 incrustados en: #{db_file}"
res = engine.migrate_embedded_base64!(db_file, audit_file: audit_file)
puts JSON.pretty_generate(res)
exit(res[:ok] ? 0 : 1)
