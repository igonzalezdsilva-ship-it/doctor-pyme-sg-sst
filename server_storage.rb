# frozen_string_literal: true

# =============================================================================
# DOCTOR PYME SG-SST - PERSISTENCIA ATÓMICA + ALMACENAMIENTO DEDUPLICADO SHA-256
# Compatible con Ruby 2.6 - 3.2 y Render Persistent Disk (/app/data)
#
# Garantías:
#   1. Un único DB_MUTEX global + tmp + fsync + File.rename atómico en /app/data
#   2. Respaldos automáticos comprimidos en GZIP nivel 9 (.json.gz) con retención
#      rotativa y restauración retrocompatible (.json, .json.gz, .dpbackup)
#   3. Deduplicación multitenant (company_id + SHA-256) con conteo de referencias
#   4. Eliminación física automática (File.delete) al reemplazar o eliminar cuando ref_count == 0
#   5. Descompresión transparente al vuelo para archivos .gz (SHA-256 bit-a-bit idéntico)
#   6. Migración automática e idempotente de Base64 incrustados en database.json
# =============================================================================

require 'json'
require 'fileutils'
require 'digest'
require 'securerandom'
require 'time'
require 'zlib'
require 'base64'
require 'set'
require 'uri'
require 'open3'
require_relative 'server_media_optimizer'

module DoctorPyme
  module Persistence
    DB_MUTEX    = Mutex.new
    AUDIT_MUTEX = Mutex.new
    INDEX_MUTEX = Mutex.new

    class << self
      attr_accessor :supabase_client
    end

    def self.write_file_atomic!(path, content, binary: false)
      dir = File.dirname(path)
      FileUtils.mkdir_p(dir) unless Dir.exist?(dir)
      tmp_path = File.join(dir, ".#{File.basename(path)}.tmp.#{Process.pid}.#{Thread.current.object_id}.#{SecureRandom.hex(4)}")
      mode = binary ? 'wb' : 'w:UTF-8'
      File.open(tmp_path, mode) do |f|
        f.write(content)
        f.flush
        f.fsync
      end
      File.rename(tmp_path, path)
      true
    ensure
      FileUtils.rm_f(tmp_path) if tmp_path && File.exist?(tmp_path)
    end

    def self.load_json_safe(path, default = {})
      return default unless path && File.exist?(path) && File.size(path) > 0
      JSON.parse(File.read(path, encoding: 'UTF-8'))
    rescue => e
      warn "⚠️ [PERSISTENCIA] Error leyendo JSON #{path}: #{e.message}"
      default
    end

    def self.write_db_atomic!(db_file, db_hash, already_locked: false, skip_supabase: false)
      payload = nil
      runner = lambda do
        payload = JSON.pretty_generate(db_hash)
        write_file_atomic!(db_file, payload, binary: false)
      end
      res = already_locked ? runner.call : DB_MUTEX.synchronize(&runner)

      if !skip_supabase && payload && supabase_client && supabase_client.enabled? && File.basename(db_file.to_s) == 'database.json'
        begin
          supabase_client.enqueue_state_sync(payload, db_hash: db_hash, source: 'write_db_atomic')
        rescue => e
          warn "⚠️ [SUPABASE] Error encolando sincronización de estado: #{e.message}"
        end
      end

      res
    end

    def self.with_db_transaction(db_file)
      DB_MUTEX.synchronize do
        db = load_json_safe(db_file, {})
        result = yield(db)
        db['updatedAt'] ||= Time.now.iso8601
        write_db_atomic!(db_file, db, already_locked: true)
        result
      end
    end

    def self.append_audit!(audit_file, entry)
      return unless audit_file
      AUDIT_MUTEX.synchronize do
        FileUtils.mkdir_p(File.dirname(audit_file))
        File.open(audit_file, 'a:UTF-8') do |f|
          f.puts(entry.to_json)
          f.flush
          f.fsync
        end
      end
      if supabase_client && supabase_client.enabled?
        begin
          supabase_client.enqueue_audit_event(entry)
        rescue => e
          warn "⚠️ [SUPABASE] Error encolando auditoría: #{e.message}"
        end
      end
    rescue => e
      warn "⚠️ [AUDITORÍA] No se pudo escribir audit_log: #{e.message}"
    end

    # -------------------------------------------------------------------------
    # RESPALDOS COMPRIMIDOS GZIP NIVEL 9 + RETENCIÓN ROTATIVA + RETROCOMPATIBILIDAD
    # -------------------------------------------------------------------------
    def self.write_gzip_backup!(source_db_file, backup_path)
      return nil unless File.exist?(source_db_file)
      raw_bytes = File.binread(source_db_file)
      gz_io = StringIO.new
      gz_io.set_encoding('ASCII-8BIT')
      gz = Zlib::GzipWriter.new(gz_io, Zlib::BEST_COMPRESSION)
      gz.write(raw_bytes)
      gz.close
      write_file_atomic!(backup_path, gz_io.string.b, binary: true)
      backup_path
    end

    def self.create_backup_if_needed!(db_file, backups_dir, min_interval_sec: 180, max_keep: 30, force: false, prefix: 'backup')
      return nil unless File.exist?(db_file)
      FileUtils.mkdir_p(backups_dir)

      now = Time.now
      existing = Dir.glob(File.join(backups_dir, 'backup_*.json*'))
                    .reject { |p| File.basename(p).start_with?('backup_pre_') }
                    .sort_by { |p| File.mtime(p) }

      if !force && existing.any?
        latest = existing.last
        return nil if (now - File.mtime(latest)) < min_interval_sec
      end

      date_str = now.strftime('%Y-%m-%d_%H-%M-%S')
      backup_path = File.join(backups_dir, "#{prefix}_#{date_str}.json.gz")
      write_gzip_backup!(db_file, backup_path)

      # Retención rotativa (nunca borra SNAPSHOT_OFICIAL* ni pre_migration)
      all_rotating = Dir.glob(File.join(backups_dir, 'backup_*.json*'))
                        .reject { |p| File.basename(p).include?('PROTEGIDO') || File.basename(p).include?('pre_base64_migration') }
                        .sort_by { |p| File.mtime(p) }
      if all_rotating.size > max_keep
        all_rotating[0...(all_rotating.size - max_keep)].each do |old_b|
          FileUtils.rm_f(old_b)
        end
      end

      backup_path
    end

    def self.list_backups(backups_dir)
      return [] unless Dir.exist?(backups_dir)
      Dir.glob(File.join(backups_dir, '*.json*'))
         .select { |p| File.file?(p) && (p.end_with?('.json') || p.end_with?('.json.gz')) }
         .sort_by { |p| File.mtime(p) }
         .reverse
         .map do |path|
           sz = File.size(path)
           {
             filename: File.basename(path),
             compressed: path.end_with?('.gz'),
             sizeBytes: sz,
             sizeKB: (sz / 1024.0).round(1),
             createdAt: File.mtime(path).iso8601
           }
         end
    end

    def self.read_backup_json(backup_path)
      raise 'Archivo de respaldo no encontrado' unless File.exist?(backup_path)
      raw = if backup_path.end_with?('.gz')
              Zlib::GzipReader.open(backup_path) { |gz| gz.read }
            else
              File.read(backup_path, encoding: 'UTF-8')
            end
      raw.force_encoding('UTF-8')
      JSON.parse(raw)
    end

    # Diagnóstico de salud física del punto de montaje (/app/data)
    def self.disk_stats(dir)
      writable = false
      begin
        FileUtils.mkdir_p(dir) unless Dir.exist?(dir)
        probe = File.join(dir, ".health_probe_#{Process.pid}_#{SecureRandom.hex(3)}")
        File.write(probe, 'ok')
        File.delete(probe)
        writable = true
      rescue
        writable = false
      end

      total_bytes = nil
      used_bytes = nil
      free_bytes = nil
      free_pct = nil
      filesystem = nil
      mount_point = nil

      begin
        out, status = Open3.capture2('df', '-kP', dir)
        if status.success?
          lines = out.to_s.lines
          if lines.size >= 2
            parts = lines[1].strip.split(/\s+/, 6)
            if parts.size >= 6
              filesystem = parts[0]
              total_bytes = parts[1].to_i * 1024
              used_bytes = parts[2].to_i * 1024
              free_bytes = parts[3].to_i * 1024
              mount_point = parts[5]
              free_pct = total_bytes > 0 ? ((free_bytes.to_f / total_bytes) * 100.0).round(1) : nil
            end
          end
        end
      rescue
      end

      {
        path: dir,
        exists: Dir.exist?(dir),
        writable: writable,
        filesystem: filesystem,
        mount_point: mount_point,
        mounted_on_render_disk: mount_point == '/app/data' || dir.start_with?('/app/data'),
        total_bytes: total_bytes,
        used_bytes: used_bytes,
        free_bytes: free_bytes,
        free_pct: free_pct
      }
    end
  end

  # ===========================================================================
  # MOTOR CENTRAL DE ALMACENAMIENTO MULTITENANT CON DEDUPLICACIÓN SHA-256
  # ===========================================================================
  class StorageEngine
    attr_reader :data_dir, :storage_dir, :uploads_dir, :backups_dir, :index_file

    def initialize(data_dir:, storage_dir: nil, uploads_dir: nil, backups_dir: nil)
      @data_dir = File.expand_path(data_dir)
      @storage_dir = File.expand_path(storage_dir || File.join(@data_dir, 'storage'))
      @uploads_dir = File.expand_path(uploads_dir || File.join(@data_dir, 'uploads'))
      @backups_dir = File.expand_path(backups_dir || File.join(@data_dir, 'backups'))
      @index_file = File.join(@data_dir, 'files-index.json')

      FileUtils.mkdir_p(@data_dir)
      FileUtils.mkdir_p(@storage_dir)
      FileUtils.mkdir_p(@uploads_dir)
      FileUtils.mkdir_p(@backups_dir)
    end

    def clean_company_id(company_id)
      cid = company_id.to_s.strip.gsub(/[^a-zA-Z0-9_-]/, '')
      cid.empty? ? 'shared' : cid
    end

    def load_index_unlocked
      idx = Persistence.load_json_safe(@index_file, nil)
      if idx.is_a?(Hash) && idx['files'].is_a?(Hash) && idx['blobs'].is_a?(Hash)
        idx['by_original_sha'] ||= {}
        return idx
      end
      { 'version' => 1, 'updated_at' => Time.now.iso8601, 'files' => {}, 'blobs' => {}, 'by_original_sha' => {} }
    end

    def save_index_unlocked!(idx)
      idx['updated_at'] = Time.now.iso8601
      Persistence.write_file_atomic!(@index_file, JSON.pretty_generate(idx), binary: false)
    end

    # Extrae file_id de una URL '/api/files/fil_xxx?company_id=...' o de un ID directo 'fil_xxx'
    def extract_file_id(id_or_url)
      s = id_or_url.to_s.strip
      return nil if s.empty?
      if s =~ %r{(?:/sst)?/api/files/(fil_[a-zA-Z0-9_-]+)}
        return Regexp.last_match(1)
      end
      return s if s =~ /\Afil_[a-zA-Z0-9_-]+\z/
      nil
    end

    # -------------------------------------------------------------------------
    # ALMACENAMIENTO OPTIMIZADO + DEDUPLICACIÓN MULTITENANT (company_id + SHA-256)
    # -------------------------------------------------------------------------
    def store_file!(company_id:, bytes:, filename: '', mime_type: '', category: 'evidence', module_name: 'general', replace_file_id: nil, base_prefix: '')
      cid = clean_company_id(company_id)
      raw_bytes = bytes.to_s.b

      # 1. Validación estricta de magic bytes y tamaño (antes de deduplicar para bloquear malware siempre)
      info = MediaOptimizer.inspect_and_validate!(raw_bytes, filename: filename, mime_type: mime_type, category: category)
      orig_sha256 = Digest::SHA256.hexdigest(raw_bytes)
      orig_lookup_key = "#{cid}:#{orig_sha256}:#{MediaOptimizer.normalize_category(category)}"
      safe_orig_name = sanitize_filename(filename.to_s.empty? ? "archivo#{info[:ext]}" : filename)

      # 2. Fast-path deduplicación por (company_id + SHA-256 original + categoría)
      fast_hit = nil
      fast_hit_blob = nil
      fast_hit_abs_path = nil
      Persistence::INDEX_MUTEX.synchronize do
        idx = load_index_unlocked
        existing_blob_key = idx['by_original_sha'][orig_lookup_key]
        if existing_blob_key && idx['blobs'][existing_blob_key]
          blob = idx['blobs'][existing_blob_key]
          abs_path = resolve_storage_path(blob['rel_path'])
          if abs_path && File.exist?(abs_path)
            fast_hit = create_file_record_unlocked!(
              idx,
              cid: cid,
              blob_key: existing_blob_key,
              blob: blob,
              original_name: safe_orig_name,
              original_bytes: raw_bytes.bytesize,
              original_sha256: orig_sha256,
              category: MediaOptimizer.normalize_category(category),
              module_name: module_name,
              deduplicated: true,
              base_prefix: base_prefix
            )
            fast_hit_blob = blob.dup
            fast_hit_abs_path = abs_path
            save_index_unlocked!(idx)
          end
        end
      end

      if fast_hit
        if Persistence.supabase_client && Persistence.supabase_client.enabled? && fast_hit_blob && fast_hit_abs_path
          Persistence.supabase_client.enqueue_file_mirror(file_record: fast_hit, blob: fast_hit_blob, abs_path: fast_hit_abs_path)
        end
        release_replaced_if_needed(replace_file_id, cid, fast_hit['id'])
        return fast_hit
      end

      # 3. Ejecutar pipeline de compresión máxima (fuera del lock para no bloquear otras peticiones)
      opt = MediaOptimizer.optimize!(raw_bytes, filename: safe_orig_name, mime_type: mime_type, category: category)
      disk_bytes = opt[:disk_bytes]
      blob_sha256 = Digest::SHA256.hexdigest(disk_bytes)
      blob_key = "#{cid}:#{blob_sha256}"

      stored_name = build_stored_name(safe_orig_name, opt[:ext])
      rel_path = File.join(cid, blob_sha256[0, 2], "#{blob_sha256}#{opt[:disk_ext]}")
      abs_path = File.join(@storage_dir, rel_path)

      file_record = nil
      stored_blob_copy = nil
      stored_abs_path = abs_path
      Persistence::INDEX_MUTEX.synchronize do
        idx = load_index_unlocked
        existing_blob = idx['blobs'][blob_key]
        dedup = false

        if existing_blob && File.exist?(File.join(@storage_dir, existing_blob['rel_path']))
          dedup = true
          blob = existing_blob
          stored_abs_path = File.join(@storage_dir, existing_blob['rel_path'])
        else
          Persistence.write_file_atomic!(abs_path, disk_bytes, binary: true)
          blob = {
            'blob_key' => blob_key,
            'company_id' => cid,
            'sha256' => blob_sha256,
            'rel_path' => rel_path,
            'disk_bytes' => disk_bytes.bytesize,
            'logical_bytes' => opt[:optimized_bytes],
            'mime_type' => opt[:mime_type],
            'ext' => opt[:ext],
            'disk_ext' => opt[:disk_ext],
            'storage_encoding' => opt[:storage_encoding],
            'optimizer' => opt[:optimizer],
            'ref_count' => 0,
            'created_at' => Time.now.iso8601
          }
          idx['blobs'][blob_key] = blob
        end

        idx['by_original_sha'][orig_lookup_key] = blob_key

        file_record = create_file_record_unlocked!(
          idx,
          cid: cid,
          blob_key: blob_key,
          blob: blob,
          original_name: safe_orig_name,
          stored_name: stored_name,
          original_bytes: opt[:original_bytes],
          original_sha256: orig_sha256,
          category: opt[:category],
          module_name: module_name,
          deduplicated: dedup,
          base_prefix: base_prefix
        )
        stored_blob_copy = blob.dup
        save_index_unlocked!(idx)
      end

      if Persistence.supabase_client && Persistence.supabase_client.enabled? && file_record && stored_blob_copy
        Persistence.supabase_client.enqueue_file_mirror(file_record: file_record, blob: stored_blob_copy, abs_path: stored_abs_path)
      end

      release_replaced_if_needed(replace_file_id, cid, file_record['id'])
      file_record
    end

    def store_data_url!(company_id:, data_url:, filename: '', mime_type: '', category: 'evidence', module_name: 'general', replace_file_id: nil, base_prefix: '')
      decoded_bytes, detected_mime = decode_data_url(data_url)
      eff_mime = mime_type.to_s.empty? ? detected_mime.to_s : mime_type.to_s
      store_file!(
        company_id: company_id,
        bytes: decoded_bytes,
        filename: filename,
        mime_type: eff_mime,
        category: category,
        module_name: module_name,
        replace_file_id: replace_file_id,
        base_prefix: base_prefix
      )
    end

    def decode_data_url(data_url)
      s = data_url.to_s
      if s.start_with?('data:')
        header, payload = s.split(',', 2)
        payload ||= ''
        mime = header[/\Adata:([^;,]+)/, 1] || ''
        if header.include?(';base64')
          return [Base64.decode64(payload), mime]
        else
          # SVG u otros payloads URI-encoded / UTF-8
          decoded = URI.decode_www_form_component(payload) rescue payload
          return [decoded.b, mime]
        end
      else
        [Base64.decode64(s), '']
      end
    end

    # -------------------------------------------------------------------------
    # LECTURA SEGURA CON AISLAMIENTO MULTITENANT Y DESCOMPRESIÓN TRANSPARENTE
    # -------------------------------------------------------------------------
    def fetch_file_for_tenant(file_id, requested_company_id: nil, allowed_tenants: nil, is_super_admin: false)
      fid = extract_file_id(file_id) || file_id.to_s.strip
      meta = nil
      blob = nil

      Persistence::INDEX_MUTEX.synchronize do
        idx = load_index_unlocked
        meta = idx['files'][fid]
        blob = meta ? idx['blobs'][meta['blob_key']] : nil
      end

      return { error: :not_found, message: 'Archivo no encontrado.' } unless meta && blob

      owner_cid = meta['company_id'].to_s
      req_cid = requested_company_id.to_s.strip

      # Aislamiento estricto multitenant (rechaza cross-tenant con 403/404)
      unless is_super_admin
        if !req_cid.empty? && !same_company?(owner_cid, req_cid)
          return { error: :forbidden, message: 'Acceso denegado: aislamiento multitenant entre empresas.' }
        end
        if allowed_tenants && !allowed_tenants.empty?
          unless allowed_tenants.any? { |t| same_company?(owner_cid, t.to_s) }
            return { error: :forbidden, message: 'Acceso denegado: la sesión no pertenece a la empresa propietaria del archivo.' }
          end
        end
      end

      abs_path = resolve_storage_path(blob['rel_path'])
      if abs_path && !File.exist?(abs_path) && Persistence.supabase_client && Persistence.supabase_client.enabled?
        dl = Persistence.supabase_client.download_storage_blob(blob['rel_path'])
        if dl[:ok] && dl[:bytes]
          Persistence.write_file_atomic!(abs_path, dl[:bytes], binary: true)
        end
      end
      return { error: :not_found, message: 'Blob físico no encontrado en almacenamiento.' } unless abs_path && File.exist?(abs_path)

      {
        ok: true,
        meta: meta,
        blob: blob,
        abs_path: abs_path,
        gzipped: blob['storage_encoding'] == 'gzip'
      }
    end

    def read_decompressed_bytes(abs_path, gzipped)
      if gzipped
        Zlib::GzipReader.open(abs_path) { |gz| gz.read.b }
      else
        File.binread(abs_path)
      end
    end

    # -------------------------------------------------------------------------
    # LIBERACIÓN DE REFERENCIAS Y BORRADO FÍSICO (File.delete cuando ref_count == 0)
    # -------------------------------------------------------------------------
    def release_file!(id_or_url, company_id: nil, is_super_admin: false)
      return { ok: false, deleted_blob: false, reason: 'empty' } if id_or_url.to_s.strip.empty?

      fid = extract_file_id(id_or_url)
      if fid
        return release_indexed_file!(fid, company_id: company_id, is_super_admin: is_super_admin)
      end

      # Fallback para archivos legacy en /uploads/...
      if id_or_url.to_s.start_with?('/uploads/', '/sst/uploads/')
        return delete_legacy_upload_if_safe!(id_or_url)
      end

      { ok: false, deleted_blob: false, reason: 'unrecognized_ref' }
    end

    def release_indexed_file!(fid, company_id: nil, is_super_admin: false)
      deleted_blob = false
      freed_bytes = 0
      removed_path = nil
      removed_rel_path = nil

      Persistence::INDEX_MUTEX.synchronize do
        idx = load_index_unlocked
        meta = idx['files'][fid]
        return { ok: false, error: :not_found, deleted_blob: false } unless meta

        if !is_super_admin && company_id && !company_id.to_s.strip.empty? && !same_company?(meta['company_id'], company_id)
          return { ok: false, error: :forbidden, deleted_blob: false }
        end

        blob_key = meta['blob_key']
        idx['files'].delete(fid)

        # Recalcular referencias activas del blob
        remaining_refs = idx['files'].values.count { |f| f['blob_key'] == blob_key }
        blob = idx['blobs'][blob_key]
        if blob
          blob['ref_count'] = remaining_refs
          if remaining_refs <= 0
            removed_rel_path = blob['rel_path']
            abs_path = resolve_storage_path(blob['rel_path'])
            if abs_path && File.exist?(abs_path)
              freed_bytes = File.size(abs_path)
              File.delete(abs_path)
              removed_path = abs_path
              prune_empty_parent_dirs(File.dirname(abs_path), @storage_dir)
            end
            idx['blobs'].delete(blob_key)
            idx['by_original_sha'].delete_if { |_k, v| v == blob_key }
            deleted_blob = true
          end
        end

        save_index_unlocked!(idx)
      end

      if Persistence.supabase_client && Persistence.supabase_client.enabled?
        Persistence.supabase_client.enqueue_file_delete(
          file_id: fid,
          rel_path: removed_rel_path,
          deleted_blob: deleted_blob
        )
      end

      {
        ok: true,
        file_id: fid,
        deleted_blob: deleted_blob,
        freed_bytes: freed_bytes,
        removed_path: removed_path
      }
    end

    # Libera todos los archivos asociados a cualquier estructura/registro eliminado
    def release_references_in_object!(obj, company_id: nil, is_super_admin: true)
      refs = collect_file_refs(obj)
      released = 0
      freed = 0
      refs.each do |ref|
        res = release_file!(ref, company_id: company_id, is_super_admin: is_super_admin)
        if res[:ok]
          released += 1
          freed += res[:freed_bytes].to_i
        end
      end
      { released_refs: released, freed_bytes: freed }
    end

    def delete_company_files!(company_id)
      cid = clean_company_id(company_id)
      file_ids = []
      Persistence::INDEX_MUTEX.synchronize do
        idx = load_index_unlocked
        file_ids = idx['files'].select { |_fid, m| m['company_id'] == cid }.keys
      end
      freed = 0
      blobs_deleted = 0
      file_ids.each do |fid|
        res = release_indexed_file!(fid, company_id: cid, is_super_admin: true)
        freed += res[:freed_bytes].to_i
        blobs_deleted += 1 if res[:deleted_blob]
      end
      # Eliminar subdirectorio legacy de la empresa en uploads/tenants/<cid> si existe
      legacy_dir = File.join(@uploads_dir, 'tenants', cid)
      if Dir.exist?(legacy_dir)
        Dir.glob(File.join(legacy_dir, '**', '*')).each { |f| freed += File.size(f) if File.file?(f) }
        FileUtils.rm_rf(legacy_dir)
      end
      { files_removed: file_ids.size, blobs_deleted: blobs_deleted, freed_bytes: freed }
    end

    # -------------------------------------------------------------------------
    # AUDITORÍA Y LIMPIEZA SEGURA DE HUÉRFANOS
    # -------------------------------------------------------------------------
    def audit_and_clean_orphans!(db, dry_run: true, grace_seconds: 60)
      referenced_ids = Set.new
      referenced_uploads = Set.new
      collect_all_db_refs(db, referenced_ids, referenced_uploads)

      orphan_file_ids = []
      orphan_blob_keys = []
      orphan_disk_files = []
      freed_bytes = 0
      now = Time.now

      Persistence::INDEX_MUTEX.synchronize do
        idx = load_index_unlocked

        # 1. Archivos indexados sin ninguna referencia viva en database.json
        idx['files'].each do |fid, meta|
          next if referenced_ids.include?(fid)
          created = Time.parse(meta['created_at'].to_s) rescue Time.at(0)
          next if (now - created) < grace_seconds
          orphan_file_ids << fid
        end

        unless dry_run
          orphan_file_ids.each { |fid| idx['files'].delete(fid) }
        end

        # 2. Blobs con ref_count == 0
        live_blob_counts = Hash.new(0)
        idx['files'].each_value { |m| live_blob_counts[m['blob_key']] += 1 }
        idx['blobs'].each do |bkey, blob|
          count = live_blob_counts[bkey]
          blob['ref_count'] = count unless dry_run
          if count <= 0
            orphan_blob_keys << bkey
            abs = resolve_storage_path(blob['rel_path'])
            if abs && File.exist?(abs)
              freed_bytes += File.size(abs)
              unless dry_run
                File.delete(abs)
                prune_empty_parent_dirs(File.dirname(abs), @storage_dir)
              end
            end
          end
        end

        unless dry_run
          orphan_blob_keys.each { |bk| idx['blobs'].delete(bk) }
          idx['by_original_sha'].delete_if { |_k, bk| !idx['blobs'].key?(bk) }
        end

        # 3. Archivos físicos sueltos en STORAGE_DIR no registrados en index['blobs']
        tracked_rel_paths = idx['blobs'].values.map { |b| b['rel_path'] }.to_set
        Dir.glob(File.join(@storage_dir, '**', '*')).each do |fp|
          next unless File.file?(fp)
          next if File.basename(fp).start_with?('.')
          rel = fp.sub("#{@storage_dir}/", '')
          next if tracked_rel_paths.include?(rel)
          next if (now - File.mtime(fp)) < grace_seconds
          orphan_disk_files << rel
          freed_bytes += File.size(fp)
          unless dry_run
            File.delete(fp)
            prune_empty_parent_dirs(File.dirname(fp), @storage_dir)
          end
        end

        save_index_unlocked!(idx) unless dry_run
      end

      {
        ok: true,
        dry_run: dry_run,
        referenced_files_count: referenced_ids.size,
        orphan_file_ids: orphan_file_ids,
        orphan_blobs_count: orphan_blob_keys.size,
        orphan_disk_files: orphan_disk_files,
        reclaimable_or_freed_bytes: freed_bytes
      }
    end

    # -------------------------------------------------------------------------
    # MÉTRICAS DE ALMACENAMIENTO POR EMPRESA Y GLOBAL (SUPER ADMIN)
    # -------------------------------------------------------------------------
    def compute_metrics(db: nil, company_id: nil, db_file: nil)
      idx = Persistence::INDEX_MUTEX.synchronize { load_index_unlocked }

      # Agrupar blobs y archivos por empresa
      by_company = {}
      ensure_co = lambda do |cid|
        by_company[cid] ||= {
          company_id: cid,
          company_name: cid,
          files_count: 0,
          unique_blobs_count: 0,
          deduplicated_files_count: 0,
          original_bytes: 0,
          logical_bytes: 0,
          real_disk_bytes: 0,
          compression_saved_bytes: 0,
          dedup_saved_bytes: 0,
          total_saved_bytes: 0,
          savings_pct: 0.0,
          by_category: {}
        }
      end

      if db.is_a?(Hash) && db['empresas'].is_a?(Array)
        db['empresas'].each do |e|
          next unless e.is_a?(Hash) && e['id']
          c = ensure_co.call(clean_company_id(e['id']))
          c[:company_name] = e['razonSocial'] || e['razon_social'] || e['id']
        end
      end

      idx['blobs'].each_value do |blob|
        cid = blob['company_id'].to_s
        next if company_id && !company_id.to_s.empty? && !same_company?(cid, company_id)
        c = ensure_co.call(cid)
        c[:unique_blobs_count] += 1
        c[:real_disk_bytes] += blob['disk_bytes'].to_i
      end

      idx['files'].each_value do |meta|
        cid = meta['company_id'].to_s
        next if company_id && !company_id.to_s.empty? && !same_company?(cid, company_id)
        c = ensure_co.call(cid)
        c[:files_count] += 1
        orig = meta['original_bytes'].to_i
        opt = meta['optimized_bytes'].to_i
        disk = meta['disk_bytes'].to_i
        c[:original_bytes] += orig
        c[:logical_bytes] += opt
        if meta['deduplicated']
          c[:deduplicated_files_count] += 1
          c[:dedup_saved_bytes] += disk
        end
        cat = meta['category'].to_s
        c[:by_category][cat] ||= { count: 0, original_bytes: 0, disk_bytes: 0 }
        c[:by_category][cat][:count] += 1
        c[:by_category][cat][:original_bytes] += orig
        c[:by_category][cat][:disk_bytes] += (meta['deduplicated'] ? 0 : disk)
      end

      # Contar archivos legacy aún en uploads/
      legacy_uploads_bytes = 0
      legacy_uploads_count = 0
      if Dir.exist?(@uploads_dir)
        Dir.glob(File.join(@uploads_dir, '**', '*')).each do |f|
          next unless File.file?(f) && File.basename(f) != '.gitkeep'
          legacy_uploads_count += 1
          legacy_uploads_bytes += File.size(f)
        end
      end

      global = {
        files_count: 0,
        unique_blobs_count: 0,
        deduplicated_files_count: 0,
        original_bytes: 0,
        logical_bytes: 0,
        real_disk_bytes: 0,
        compression_saved_bytes: 0,
        dedup_saved_bytes: 0,
        total_saved_bytes: 0,
        savings_pct: 0.0,
        legacy_uploads_count: legacy_uploads_count,
        legacy_uploads_bytes: legacy_uploads_bytes,
        database_json_bytes: (db_file && File.exist?(db_file) ? File.size(db_file) : 0),
        backups_count: Persistence.list_backups(@backups_dir).size,
        backups_bytes: Persistence.list_backups(@backups_dir).sum { |b| b[:sizeBytes].to_i }
      }

      by_company.each_value do |c|
        c[:total_saved_bytes] = [c[:original_bytes] - c[:real_disk_bytes], 0].max
        c[:compression_saved_bytes] = [c[:total_saved_bytes] - c[:dedup_saved_bytes], 0].max
        c[:savings_pct] = c[:original_bytes] > 0 ? ((c[:total_saved_bytes].to_f / c[:original_bytes]) * 100.0).round(1) : 0.0

        global[:files_count] += c[:files_count]
        global[:unique_blobs_count] += c[:unique_blobs_count]
        global[:deduplicated_files_count] += c[:deduplicated_files_count]
        global[:original_bytes] += c[:original_bytes]
        global[:logical_bytes] += c[:logical_bytes]
        global[:real_disk_bytes] += c[:real_disk_bytes]
        global[:dedup_saved_bytes] += c[:dedup_saved_bytes]
      end

      global[:total_saved_bytes] = [global[:original_bytes] - global[:real_disk_bytes], 0].max
      global[:compression_saved_bytes] = [global[:total_saved_bytes] - global[:dedup_saved_bytes], 0].max
      global[:savings_pct] = global[:original_bytes] > 0 ? ((global[:total_saved_bytes].to_f / global[:original_bytes]) * 100.0).round(1) : 0.0

      {
        ok: true,
        generated_at: Time.now.iso8601,
        global: global,
        companies: by_company.values.sort_by { |c| -c[:real_disk_bytes] },
        disk: Persistence.disk_stats(@data_dir),
        tools: MediaOptimizer.available_tools.transform_values { |v| !v.nil? }
      }
    end

    # -------------------------------------------------------------------------
    # MIGRACIÓN AUTOMÁTICA E IDEMPOTENTE DE BASE64 INCRUSTADOS EN database.json
    # -------------------------------------------------------------------------
    def count_embedded_data_uris(obj)
      count = 0
      bytes = 0
      walk = lambda do |node|
        if node.is_a?(Hash)
          node.each_value { |v| walk.call(v) }
        elsif node.is_a?(Array)
          node.each { |v| walk.call(v) }
        elsif node.is_a?(String) && node.start_with?('data:') && node.bytesize > 64
          count += 1
          bytes += node.bytesize
        end
      end
      walk.call(obj)
      { count: count, bytes: bytes }
    end

    # Sanea cualquier data: URI presente en un Hash de BD (en memoria) reemplazándolo por /api/files/:id?company_id=...
    def sanitize_db_base64_in_memory!(db, default_company_id: 'emp-1790438946268')
      stats = { migrated: 0, deduplicated: 0, skipped: 0, original_data_bytes: 0, stored_disk_bytes: 0 }

      walk = lambda do |node, ctx_company, path_hint|
        if node.is_a?(Hash)
          # Detectar empresa propietaria en este nodo
          local_cid = node['companyId'] || node['tenant_id'] || node['company_id']
          if local_cid.nil? && %w[empresas tenants].include?(path_hint) && node['id']
            local_cid = node['id']
          end
          eff_cid = local_cid && !local_cid.to_s.strip.empty? ? local_cid.to_s : ctx_company

          node.keys.each do |k|
            v = node[k]
            # Si estamos dentro de evaluaciones/diagramas, la clave es el company_id
            child_cid = %w[evaluaciones diagramas].include?(path_hint) ? k.to_s : eff_cid
            if v.is_a?(String) && v.start_with?('data:') && v.bytesize > 64
              begin
                cat = infer_category_from_key(k.to_s, path_hint.to_s)
                fname = infer_filename_from_node(node, k.to_s, v)
                rec = store_data_url!(
                  company_id: eff_cid,
                  data_url: v,
                  filename: fname,
                  category: cat,
                  module_name: "migrated_#{path_hint}"
                )
                node[k] = rec['url']
                # Sincronizar campos hermanos comunes si existen en el mismo objeto
                node['url'] = rec['url'] if k == 'dataUrl' && (node['url'].to_s.empty? || node['url'].to_s.start_with?('data:'))
                node['file_id'] = rec['id'] if %w[dataUrl facturaUrl foto_url logoUrl logo_url].include?(k)
                node['sha256'] = rec['sha256'] if %w[dataUrl facturaUrl].include?(k)
                stats[:migrated] += 1
                stats[:deduplicated] += 1 if rec['deduplicated']
                stats[:original_data_bytes] += v.bytesize
                stats[:stored_disk_bytes] += rec['additional_disk_bytes'].to_i
              rescue => e
                stats[:skipped] += 1
                warn "⚠️ [MIGRACIÓN BASE64] Omitido #{path_hint}.#{k} (#{eff_cid}): #{e.message}"
              end
            else
              walk.call(v, child_cid, k.to_s)
            end
          end
        elsif node.is_a?(Array)
          node.each_with_index do |item, idx|
            if item.is_a?(String) && item.start_with?('data:') && item.bytesize > 64
              begin
                cat = infer_category_from_key(path_hint.to_s, path_hint.to_s)
                rec = store_data_url!(
                  company_id: ctx_company,
                  data_url: item,
                  filename: "archivo_#{idx}",
                  category: cat,
                  module_name: "migrated_#{path_hint}"
                )
                node[idx] = rec['url']
                stats[:migrated] += 1
                stats[:deduplicated] += 1 if rec['deduplicated']
                stats[:original_data_bytes] += item.bytesize
                stats[:stored_disk_bytes] += rec['additional_disk_bytes'].to_i
              rescue => e
                stats[:skipped] += 1
                warn "⚠️ [MIGRACIÓN BASE64] Omitido #{path_hint}[#{idx}]: #{e.message}"
              end
            else
              walk.call(item, ctx_company, path_hint)
            end
          end
        end
      end

      walk.call(db, default_company_id, 'root')
      stats
    end

    # Ejecuta migración segura con respaldo .json.gz previo y escritura atómica
    def migrate_embedded_base64!(db_file, audit_file: nil)
      return { ok: true, status: 'no_db' } unless File.exist?(db_file)

      before_bytes = File.size(db_file)
      result = nil

      Persistence::DB_MUTEX.synchronize do
        db = Persistence.load_json_safe(db_file, nil)
        return { ok: false, error: 'database.json ilegible' } unless db.is_a?(Hash)

        scan = count_embedded_data_uris(db)
        if scan[:count] == 0
          result = {
            ok: true,
            status: 'already_clean',
            before_bytes: before_bytes,
            after_bytes: before_bytes,
            savings_bytes: 0,
            savings_pct: 0.0,
            migrated: 0,
            backup_path: nil
          }
          next
        end

        # 1. Respaldo comprimido obligatorio ANTES de modificar nada
        ts = Time.now.strftime('%Y-%m-%d_%H-%M-%S')
        backup_path = File.join(@backups_dir, "backup_pre_base64_migration_#{ts}.json.gz")
        Persistence.write_gzip_backup!(db_file, backup_path)
        unless File.exist?(backup_path) && File.size(backup_path) > 0
          raise 'No se pudo verificar el respaldo previo de seguridad antes de migrar Base64.'
        end

        # 2. Extraer, optimizar, deduplicar y reemplazar por URLs ligeras
        stats = sanitize_db_base64_in_memory!(db)
        db['updatedAt'] = Time.now.iso8601

        # 3. Escritura atómica con fsync + rename
        Persistence.write_db_atomic!(db_file, db, already_locked: true)
        after_bytes = File.size(db_file)
        saved = [before_bytes - after_bytes, 0].max
        pct = before_bytes > 0 ? ((saved.to_f / before_bytes) * 100.0).round(1) : 0.0

        Persistence.append_audit!(audit_file, {
          timestamp: Time.now.iso8601,
          action: 'MIGRATE_BASE64_TO_STORAGE',
          backup_file: File.basename(backup_path),
          migrated_items: stats[:migrated],
          deduplicated_items: stats[:deduplicated],
          before_bytes: before_bytes,
          after_bytes: after_bytes,
          savings_pct: pct
        }) if audit_file

        result = {
          ok: true,
          status: 'migrated',
          backup_path: backup_path,
          before_bytes: before_bytes,
          after_bytes: after_bytes,
          savings_bytes: saved,
          savings_pct: pct,
          migrated: stats[:migrated],
          deduplicated: stats[:deduplicated],
          skipped: stats[:skipped],
          stored_disk_bytes: stats[:stored_disk_bytes]
        }
      end

      result
    end

    private

    def create_file_record_unlocked!(idx, cid:, blob_key:, blob:, original_name:, original_bytes:, original_sha256:, category:, module_name:, deduplicated:, stored_name: nil, base_prefix: '')
      file_id = "fil_#{Time.now.to_i}_#{SecureRandom.hex(6)}"
      s_name = stored_name || build_stored_name(original_name, blob['ext'])
      disk_sz = blob['disk_bytes'].to_i
      opt_sz = blob['logical_bytes'].to_i
      add_disk = deduplicated ? 0 : disk_sz
      sav_bytes = [original_bytes - disk_sz, 0].max
      sav_pct = original_bytes > 0 ? ((sav_bytes.to_f / original_bytes) * 100.0).round(1) : 0.0
      prefix = base_prefix.to_s
      url = "#{prefix}/api/files/#{file_id}?company_id=#{cid}"

      record = {
        'id' => file_id,
        'company_id' => cid,
        'blob_key' => blob_key,
        'url' => url,
        'original_name' => original_name,
        'stored_name' => s_name,
        'mime_type' => blob['mime_type'],
        'ext' => blob['ext'],
        'category' => category,
        'module' => module_name.to_s,
        'original_bytes' => original_bytes,
        'optimized_bytes' => opt_sz,
        'disk_bytes' => disk_sz,
        'additional_disk_bytes' => add_disk,
        'savings_bytes' => sav_bytes,
        'savings_pct' => sav_pct,
        'deduplicated' => deduplicated,
        'sha256' => blob['sha256'],
        'original_sha256' => original_sha256,
        'storage_encoding' => blob['storage_encoding'],
        'optimizer' => blob['optimizer'],
        'created_at' => Time.now.iso8601
      }

      idx['files'][file_id] = record
      blob['ref_count'] = idx['files'].values.count { |f| f['blob_key'] == blob_key }
      record
    end

    def release_replaced_if_needed(replace_file_id, cid, new_file_id)
      return if replace_file_id.to_s.strip.empty?
      old_fid = extract_file_id(replace_file_id)
      return if old_fid && old_fid == new_file_id
      release_file!(replace_file_id, company_id: cid, is_super_admin: false)
    rescue => e
      warn "⚠️ [STORAGE] Error liberando replace_file_id=#{replace_file_id}: #{e.message}"
    end

    def delete_legacy_upload_if_safe!(url_str)
      rel = url_str.to_s.sub(%r{\A(?:/sst)?/uploads/}, '').split('?').first.to_s
      return { ok: false, deleted_blob: false } if rel.empty? || rel.include?('..')
      full = File.expand_path(File.join(@uploads_dir, rel))
      root = File.expand_path(@uploads_dir)
      return { ok: false, deleted_blob: false } unless full.start_with?(root + '/')
      if File.file?(full)
        sz = File.size(full)
        File.delete(full)
        prune_empty_parent_dirs(File.dirname(full), @uploads_dir)
        return { ok: true, deleted_blob: true, freed_bytes: sz, removed_path: full }
      end
      { ok: false, deleted_blob: false }
    end

    def resolve_storage_path(rel_path)
      return nil if rel_path.to_s.empty? || rel_path.to_s.include?('..')
      full = File.expand_path(File.join(@storage_dir, rel_path))
      root = File.expand_path(@storage_dir)
      return nil unless full.start_with?(root + '/')
      full
    end

    def prune_empty_parent_dirs(dir, stop_root)
      curr = File.expand_path(dir)
      root = File.expand_path(stop_root)
      while curr.start_with?(root + '/') && curr != root
        break unless Dir.exist?(curr)
        break unless (Dir.entries(curr) - ['.', '..']).empty?
        Dir.rmdir(curr) rescue break
        curr = File.dirname(curr)
      end
    end

    def same_company?(cid_a, cid_b)
      a = clean_company_id(cid_a)
      b = clean_company_id(cid_b)
      return true if a == b
      # Compatibilidad con alias histórico de Ladrillos Ochoa Ltda.
      aliases = %w[emp-1790438946268 emp-004]
      aliases.include?(a) && aliases.include?(b)
    end

    def sanitize_filename(name)
      base = File.basename(name.to_s.strip)
      cleaned = base.gsub(/[^a-zA-Z0-9._-]/, '_').gsub(/_+/, '_')
      cleaned.empty? ? 'archivo.bin' : cleaned[0, 120]
    end

    def build_stored_name(orig_name, new_ext)
      base = orig_name.sub(/\.[^.]+\z/, '')
      base = 'archivo' if base.empty?
      "#{base}#{new_ext}"
    end

    def infer_category_from_key(key, path_hint)
      k = "#{path_hint}_#{key}".downcase
      return 'logo' if k.include?('logo')
      return 'signature' if k.include?('firma') || k.include?('sign')
      return 'diagram' if k.include?('organigrama') || k.include?('mapa') || k.include?('diag')
      return 'photo' if k.include?('foto') || k.include?('photo') || k.include?('antes') || k.include?('durante') || k.include?('despues')
      'evidence'
    end

    def infer_filename_from_node(node, key, data_url)
      cand = node['nombre'] || node['file_name'] || node['facturaNombre'] || node['original_name']
      return cand.to_s unless cand.to_s.strip.empty?
      mime = data_url[/\Adata:([^;,]+)/, 1].to_s.downcase
      ext = case mime
            when /pdf/  then '.pdf'
            when /webp/ then '.webp'
            when /png/  then '.png'
            when /svg/  then '.svg'
            when /jpeg|jpg/ then '.jpg'
            when /mp4/  then '.mp4'
            else '.bin'
            end
      "#{key.gsub(/[^a-zA-Z0-9_-]/, '_')}#{ext}"
    end

    def collect_file_refs(obj, refs = Set.new)
      if obj.is_a?(Hash)
        obj.each_value { |v| collect_file_refs(v, refs) }
      elsif obj.is_a?(Array)
        obj.each { |v| collect_file_refs(v, refs) }
      elsif obj.is_a?(String)
        if obj =~ %r{(?:/sst)?/api/files/(fil_[a-zA-Z0-9_-]+)}
          refs << Regexp.last_match(1)
        elsif obj =~ /\Afil_[a-zA-Z0-9_-]+\z/
          refs << obj
        elsif obj.start_with?('/uploads/', '/sst/uploads/')
          refs << obj
        end
      end
      refs
    end

    def collect_all_db_refs(node, id_set, upload_set)
      if node.is_a?(Hash)
        node.each_value { |v| collect_all_db_refs(v, id_set, upload_set) }
      elsif node.is_a?(Array)
        node.each { |v| collect_all_db_refs(v, id_set, upload_set) }
      elsif node.is_a?(String)
        node.scan(%r{fil_[a-zA-Z0-9_-]+}) { |m| id_set << m } if node.include?('fil_')
        if node.start_with?('/uploads/', '/sst/uploads/')
          upload_set << node.sub(%r{\A(?:/sst)?/uploads/}, '').split('?').first
        end
      end
    end
  end
end
