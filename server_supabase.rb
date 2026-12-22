# frozen_string_literal: true

# =============================================================================
# DOCTOR PYME SG-SST - CONECTOR DE RESPALDO Y ALMACENAMIENTO EN SUPABASE
#
# Sin gemas externas (100% Ruby stdlib: Net::HTTP + Zlib + Digest + Base64).
# Compatible con Render Starter (512 MB RAM) y Ruby 2.7 - 3.3.
#
# Capacidades:
#   1. Doble escritura (Dual-Write) no bloqueante en hilo de fondo con
#      coalescencia (siempre sincroniza el estado más reciente) y reintentos.
#   2. Compresión GZIP nivel 9 + verificación SHA-256 bit-a-bit.
#   3. Doble redundancia: estado vivo en PostgreSQL (sg_sst_live_state) Y en
#      Supabase Storage (backups/live/database.json.gz) + snapshots históricos.
#   4. Réplica append-only de auditoría legal (sg_sst_audit_log).
#   5. Espejo de archivos optimizados en Supabase Storage + recuperación
#      transparente si falta un archivo en el disco local.
#   6. Auto-recuperación al arranque si database.json falta o está corrupto.
# =============================================================================

require 'net/http'
require 'uri'
require 'json'
require 'zlib'
require 'stringio'
require 'base64'
require 'digest'
require 'time'
require 'fileutils'

module DoctorPyme
  class SupabaseBackupClient
    DEFAULT_BUCKET = 'sg-sst-storage'
    LIVE_STATE_ID = 'primary'
    LIVE_STORAGE_PATH = 'backups/live/database.json.gz'

    attr_reader :url, :bucket, :snapshot_interval_sec, :snapshot_keep

    def initialize(
      url: ENV['SUPABASE_URL'],
      service_role_key: ENV['SUPABASE_SERVICE_ROLE_KEY'],
      bucket: ENV['SUPABASE_STORAGE_BUCKET'],
      snapshot_interval_sec: ENV['SUPABASE_SNAPSHOT_INTERVAL_SEC'],
      snapshot_keep: ENV['SUPABASE_SNAPSHOT_KEEP'],
      enabled_flag: ENV['SUPABASE_SYNC_ENABLED'],
      start_worker: true
    )
      raw_url = url.to_s.strip.sub(%r{/+\z}, '')
      # Normalizar si el usuario copió la URL de Data API (/rest/v1) o Storage (/storage/v1)
      @url = raw_url.sub(%r{/(?:rest|storage|auth)/v1\z}i, '')
      @service_role_key = service_role_key.to_s.strip
      @bucket = (bucket.to_s.strip.empty? ? DEFAULT_BUCKET : bucket.to_s.strip)
      @snapshot_interval_sec = [(snapshot_interval_sec || 180).to_i, 30].max
      @snapshot_keep = [(snapshot_keep || 60).to_i, 10].max
      @explicit_disabled = %w[0 false no off].include?(enabled_flag.to_s.strip.downcase)

      @mutex = Mutex.new
      @cv = ConditionVariable.new
      @pending_state = nil
      @pending_audits = []
      @pending_files = []
      @stopping = false
      @worker_thread = nil

      @last_sync_at = nil
      @last_sync_sha256 = nil
      @last_snapshot_at = nil
      @last_snapshot_sha256 = nil
      @last_error = nil
      @last_error_at = nil
      @total_synced_states = 0
      @total_synced_snapshots = 0
      @total_synced_audits = 0
      @total_synced_files = 0
      @total_errors = 0

      start_background_worker! if enabled? && start_worker
    end

    def configured?
      !@url.empty? && !@service_role_key.empty?
    end

    def enabled?
      configured? && !@explicit_disabled
    end

    def status_summary
      @mutex.synchronize do
        {
          enabled: enabled?,
          configured: configured?,
          url_host: configured? ? (URI.parse(@url).host rescue nil) : nil,
          bucket: @bucket,
          snapshot_interval_sec: @snapshot_interval_sec,
          snapshot_keep: @snapshot_keep,
          worker_alive: !@worker_thread.nil? && @worker_thread.alive?,
          last_sync_at: @last_sync_at,
          last_sync_sha256: @last_sync_sha256,
          last_snapshot_at: @last_snapshot_at,
          last_error: @last_error,
          last_error_at: @last_error_at,
          pending: {
            state: !@pending_state.nil?,
            audits: @pending_audits.size,
            files: @pending_files.size
          },
          totals: {
            states: @total_synced_states,
            snapshots: @total_synced_snapshots,
            audits: @total_synced_audits,
            files: @total_synced_files,
            errors: @total_errors
          }
        }
      end
    end

    # -------------------------------------------------------------------------
    # COLA NO BLOQUEANTE (COALESCENTE) PARA PRODUCCIÓN
    # -------------------------------------------------------------------------
    def enqueue_state_sync(json_bytes, db_hash: nil, source: 'write_db_atomic', force_snapshot: false, reason: 'auto')
      return false unless enabled?
      return false if json_bytes.nil? || json_bytes.bytesize < 10

      stats = extract_db_stats(db_hash)
      @mutex.synchronize do
        prev_force = @pending_state ? @pending_state[:force_snapshot] : false
        @pending_state = {
          json_bytes: json_bytes.b,
          stats: stats,
          source: source.to_s,
          force_snapshot: prev_force || force_snapshot,
          reason: force_snapshot ? reason.to_s : (@pending_state ? @pending_state[:reason] : reason.to_s),
          enqueued_at: Time.now.iso8601
        }
        @cv.signal
      end
      true
    end

    def enqueue_audit_event(entry)
      return false unless enabled?
      return false unless entry.is_a?(Hash)

      @mutex.synchronize do
        @pending_audits << entry.dup
        @pending_audits.shift if @pending_audits.size > 500
        @cv.signal
      end
      true
    end

    def enqueue_file_mirror(file_record:, blob:, abs_path:)
      return false unless enabled?
      return false unless file_record.is_a?(Hash) && blob.is_a?(Hash) && abs_path && File.exist?(abs_path)

      @mutex.synchronize do
        @pending_files << {
          op: :upload,
          file_record: file_record.dup,
          blob: blob.dup,
          abs_path: abs_path.to_s
        }
        @pending_files.shift if @pending_files.size > 300
        @cv.signal
      end
      true
    end

    def enqueue_file_delete(file_id:, rel_path: nil, deleted_blob: false)
      return false unless enabled?
      return false if file_id.to_s.strip.empty?

      @mutex.synchronize do
        @pending_files << {
          op: :delete,
          file_id: file_id.to_s,
          rel_path: rel_path.to_s,
          deleted_blob: deleted_blob == true
        }
        @pending_files.shift if @pending_files.size > 300
        @cv.signal
      end
      true
    end

    def shutdown!(timeout_sec: 8)
      return unless @worker_thread

      @mutex.synchronize do
        @stopping = true
        @cv.broadcast
      end
      @worker_thread.join(timeout_sec)
    rescue => e
      warn "⚠️ [SUPABASE] Aviso durante cierre limpio: #{e.message}"
    end

    def record_system_data_audit(entry)
      return false unless enabled? && entry.is_a?(Hash)
      row = {
        id: entry['id'] || entry[:id] || "sda-#{Time.now.to_i}-#{SecureRandom.hex(4)}",
        tenant_id: entry['tenant_id'] || entry[:tenant_id],
        table_name: (entry['table_name'] || entry[:table_name] || 'unknown').to_s,
        record_id: (entry['record_id'] || entry[:record_id] || 'unknown').to_s,
        action: (entry['action'] || entry[:action] || 'UPDATE').to_s,
        user_id: entry['user_id'] || entry[:user_id],
        payload_snapshot: entry['payload_snapshot'] || entry[:payload_snapshot] || {},
        created_at: entry['created_at'] || entry[:created_at] || Time.now.utc.iso8601
      }
      Thread.new do
        begin
          rest_request(:post, 'system_data_audit_log', body: row.to_json, headers: { 'Prefer' => 'return=minimal' })
        rescue => e
          warn "⚠️ [SUPABASE] Aviso registrando system_data_audit_log: #{e.message}"
        end
      end
      true
    end

    # -------------------------------------------------------------------------
    # OPERACIONES SÍNCRONAS (RESPALDO INMEDIATO, RESTAURACIÓN Y MIGRACIÓN)
    # -------------------------------------------------------------------------
    def ping!
      return { ok: false, enabled: false, error: 'Supabase no está configurado (faltan SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY).' } unless enabled?

      res = rest_request(:get, 'sg_sst_live_state?select=id,sha256,raw_bytes,compressed_bytes,total_empresas,total_trabajadores,updated_at,db_updated_at&id=eq.primary&limit=1')
      if res[:ok]
        rows = JSON.parse(res[:body]) rescue []
        {
          ok: true,
          enabled: true,
          connected: true,
          live_state: rows.first
        }
      else
        {
          ok: false,
          enabled: true,
          connected: false,
          status: res[:status],
          error: res[:error]
        }
      end
    end

    def sync_state_now!(json_bytes, db_hash: nil, source: 'manual', force_snapshot: true, reason: 'manual', pinned: false)
      return { ok: false, error: 'Supabase no está configurado.' } unless enabled?

      raw_bytes_bin = json_bytes.to_s.b
      sha256 = Digest::SHA256.hexdigest(raw_bytes_bin)
      gz_bytes = gzip_compress(raw_bytes_bin)
      raw_len = raw_bytes_bin.bytesize
      gz_len = gz_bytes.bytesize
      savings_pct = raw_len > 0 ? [((raw_len - gz_len).to_f / raw_len * 100).round, 0].max : 0
      stats = extract_db_stats(db_hash || (JSON.parse(raw_bytes_bin.force_encoding('UTF-8')) rescue nil))
      now_iso = Time.now.utc.iso8601

      # 1. Subir .json.gz vivo a Supabase Storage (redundancia en Storage)
      storage_res = upload_object(LIVE_STORAGE_PATH, gz_bytes, content_type: 'application/gzip')
      unless storage_res[:ok]
        record_error!("Storage live upload: #{storage_res[:error]}")
        return { ok: false, stage: 'storage_live', error: storage_res[:error] }
      end

      # 2. Upsert estado vivo en PostgreSQL (sg_sst_live_state)
      live_row = {
        id: LIVE_STATE_ID,
        sha256: sha256,
        raw_bytes: raw_len,
        compressed_bytes: gz_len,
        savings_pct: savings_pct,
        total_empresas: stats[:empresas],
        total_trabajadores: stats[:trabajadores],
        total_evidencias: stats[:evidencias],
        storage_path: LIVE_STORAGE_PATH,
        payload_gz_b64: Base64.strict_encode64(gz_bytes),
        source: source.to_s,
        db_updated_at: stats[:db_updated_at] || now_iso,
        updated_at: now_iso
      }

      pg_res = rest_request(
        :post,
        'sg_sst_live_state?on_conflict=id',
        body: live_row.to_json,
        extra_headers: { 'Prefer' => 'resolution=merge-duplicates,return=minimal' }
      )
      unless pg_res[:ok]
        record_error!("Postgres live upsert: #{pg_res[:error]}")
        return { ok: false, stage: 'postgres_live', error: pg_res[:error] }
      end

      @mutex.synchronize do
        @last_sync_at = now_iso
        @last_sync_sha256 = sha256
        @total_synced_states += 1
      end

      # 3. Crear snapshot histórico si corresponde (por intervalo, cambio de hash o forzado)
      snapshot_created = nil
      should_snapshot = force_snapshot || should_create_snapshot?(sha256)
      if should_snapshot
        snap_res = create_snapshot_now!(
          gz_bytes: gz_bytes,
          sha256: sha256,
          raw_len: raw_len,
          gz_len: gz_len,
          stats: stats,
          reason: reason,
          pinned: pinned
        )
        snapshot_created = snap_res[:snapshot_name] if snap_res[:ok]
      end

      {
        ok: true,
        sha256: sha256,
        raw_bytes: raw_len,
        compressed_bytes: gz_len,
        savings_pct: savings_pct,
        updated_at: now_iso,
        snapshot_created: snapshot_created
      }
    end

    def sync_audit_event_now!(entry)
      return { ok: false, error: 'Supabase no está configurado.' } unless enabled?

      ts = entry['timestamp'] || entry[:timestamp] || Time.now.utc.iso8601
      action = (entry['action'] || entry[:action] || 'EVENT').to_s
      cid = entry['companyId'] || entry[:companyId] || entry['company_id'] || entry[:company_id] || entry['tenant_id'] || entry[:tenant_id]
      canonical = JSON.generate(entry)
      event_hash = Digest::SHA256.hexdigest("#{ts}|#{action}|#{canonical}")

      row = {
        event_hash: event_hash,
        event_timestamp: ts,
        action: action,
        company_id: cid ? cid.to_s : nil,
        payload: entry
      }

      res = rest_request(
        :post,
        'sg_sst_audit_log?on_conflict=event_hash',
        body: row.to_json,
        extra_headers: { 'Prefer' => 'resolution=ignore-duplicates,return=minimal' }
      )
      if res[:ok]
        @mutex.synchronize { @total_synced_audits += 1 }
        { ok: true, event_hash: event_hash }
      else
        record_error!("Audit insert: #{res[:error]}")
        { ok: false, error: res[:error] }
      end
    end

    def sync_storage_file_now!(file_record:, blob:, abs_path:)
      return { ok: false, error: 'Supabase no está configurado.' } unless enabled?
      return { ok: false, error: "Archivo local no encontrado: #{abs_path}" } unless abs_path && File.exist?(abs_path)

      rel_path = blob['rel_path'].to_s
      storage_path = "files/#{rel_path.sub(%r{\A/+}, '')}"
      content_type = blob['storage_encoding'] == 'gzip' ? 'application/gzip' : (blob['mime_type'] || 'application/octet-stream')
      raw_bytes = File.binread(abs_path)

      up_res = upload_object(storage_path, raw_bytes, content_type: content_type)
      unless up_res[:ok]
        record_error!("Storage file upload (#{storage_path}): #{up_res[:error]}")
        return { ok: false, stage: 'storage_upload', error: up_res[:error] }
      end

      row = {
        file_id: file_record['id'].to_s,
        company_id: (file_record['company_id'] || blob['company_id'] || 'global').to_s,
        blob_key: (file_record['blob_key'] || blob['blob_key']).to_s,
        sha256: (blob['sha256'] || file_record['sha256']).to_s,
        storage_path: storage_path,
        original_name: (file_record['original_name'] || File.basename(abs_path)).to_s,
        stored_name: file_record['stored_name']&.to_s,
        mime_type: (blob['mime_type'] || file_record['mime_type']).to_s,
        category: file_record['category']&.to_s,
        module_name: file_record['module_name']&.to_s,
        storage_encoding: (blob['storage_encoding'] || 'identity').to_s,
        original_bytes: file_record['original_bytes'].to_i,
        disk_bytes: raw_bytes.bytesize,
        deleted_at: nil,
        updated_at: Time.now.utc.iso8601
      }

      pg_res = rest_request(
        :post,
        'sg_sst_storage_files?on_conflict=file_id',
        body: row.to_json,
        extra_headers: { 'Prefer' => 'resolution=merge-duplicates,return=minimal' }
      )
      unless pg_res[:ok]
        record_error!("Storage file metadata upsert: #{pg_res[:error]}")
        return { ok: false, stage: 'postgres_meta', error: pg_res[:error] }
      end

      @mutex.synchronize { @total_synced_files += 1 }
      { ok: true, storage_path: storage_path, bytes: raw_bytes.bytesize }
    end

    def sync_legacy_upload_now!(rel_path:, abs_path:)
      return { ok: false, error: 'Supabase no está configurado.' } unless enabled?
      return { ok: false, error: "Archivo no encontrado: #{abs_path}" } unless abs_path && File.exist?(abs_path)

      clean_rel = rel_path.to_s.sub(%r{\A/+}, '')
      storage_path = "uploads/#{clean_rel}"
      raw_bytes = File.binread(abs_path)
      sha256 = Digest::SHA256.hexdigest(raw_bytes)
      ext = File.extname(clean_rel).downcase
      mime = case ext
             when '.pdf' then 'application/pdf'
             when '.png' then 'image/png'
             when '.jpg', '.jpeg' then 'image/jpeg'
             when '.webp' then 'image/webp'
             when '.svg' then 'image/svg+xml'
             else 'application/octet-stream'
             end

      up_res = upload_object(storage_path, raw_bytes, content_type: mime)
      return { ok: false, error: up_res[:error] } unless up_res[:ok]

      file_id = "legacy_#{Digest::SHA256.hexdigest(clean_rel)[0, 20]}"
      row = {
        file_id: file_id,
        company_id: 'legacy_uploads',
        blob_key: "legacy:#{sha256}",
        sha256: sha256,
        storage_path: storage_path,
        original_name: File.basename(clean_rel),
        stored_name: clean_rel,
        mime_type: mime,
        category: 'legacy_upload',
        module_name: 'uploads',
        storage_encoding: 'identity',
        original_bytes: raw_bytes.bytesize,
        disk_bytes: raw_bytes.bytesize,
        deleted_at: nil,
        updated_at: Time.now.utc.iso8601
      }

      pg_res = rest_request(
        :post,
        'sg_sst_storage_files?on_conflict=file_id',
        body: row.to_json,
        extra_headers: { 'Prefer' => 'resolution=merge-duplicates,return=minimal' }
      )
      return { ok: false, error: pg_res[:error] } unless pg_res[:ok]

      { ok: true, storage_path: storage_path, bytes: raw_bytes.bytesize }
    end

    def sync_file_delete_now!(file_id:, rel_path: nil, deleted_blob: false)
      return { ok: false, error: 'Supabase no está configurado.' } unless enabled?

      now_iso = Time.now.utc.iso8601
      patch_res = rest_request(
        :patch,
        "sg_sst_storage_files?file_id=eq.#{URI.encode_www_form_component(file_id.to_s)}",
        body: { deleted_at: now_iso, updated_at: now_iso }.to_json,
        extra_headers: { 'Prefer' => 'return=minimal' }
      )

      if deleted_blob && !rel_path.to_s.strip.empty?
        storage_path = "files/#{rel_path.to_s.sub(%r{\A/+}, '')}"
        delete_objects([storage_path])
      end

      { ok: patch_res[:ok], error: patch_res[:error] }
    end

    # -------------------------------------------------------------------------
    # RECUPERACIÓN Y DESCARGA DESDE SUPABASE (AUTO-RECOVERY + ROLLBACK)
    # -------------------------------------------------------------------------
    def fetch_live_state
      return { ok: false, error: 'Supabase no está configurado.' } unless enabled?

      # 1. Intentar leer desde PostgreSQL (sg_sst_live_state)
      res = rest_request(:get, 'sg_sst_live_state?id=eq.primary&limit=1')
      if res[:ok]
        rows = JSON.parse(res[:body]) rescue []
        row = rows.first
        if row && row['payload_gz_b64']
          gz_bytes = Base64.decode64(row['payload_gz_b64'].to_s)
          raw_json = gunzip_decompress(gz_bytes)
          actual_sha = Digest::SHA256.hexdigest(raw_json)
          if row['sha256'] && actual_sha != row['sha256']
            return { ok: false, error: "Checksum SHA-256 inválido en sg_sst_live_state (esperado #{row['sha256']}, obtenido #{actual_sha})." }
          end
          parsed = JSON.parse(raw_json.force_encoding('UTF-8'))
          return {
            ok: true,
            source: 'postgres_live',
            data: parsed,
            json_bytes: raw_json,
            meta: row.reject { |k, _| k == 'payload_gz_b64' }
          }
        end
      end

      # 2. Fallback: descargar backups/live/database.json.gz desde Supabase Storage
      dl = download_object(LIVE_STORAGE_PATH)
      if dl[:ok]
        raw_json = gunzip_decompress(dl[:bytes])
        parsed = JSON.parse(raw_json.force_encoding('UTF-8'))
        return {
          ok: true,
          source: 'storage_live',
          data: parsed,
          json_bytes: raw_json,
          meta: { 'storage_path' => LIVE_STORAGE_PATH, 'sha256' => Digest::SHA256.hexdigest(raw_json) }
        }
      end

      { ok: false, error: res[:error] || dl[:error] || 'No existe estado guardado aún en Supabase.' }
    rescue => e
      { ok: false, error: "Error recuperando estado vivo desde Supabase: #{e.message}" }
    end

    def list_snapshots(limit: 50)
      return { ok: false, snapshots: [], error: 'Supabase no está configurado.' } unless enabled?

      lim = [[limit.to_i, 1].max, 200].min
      res = rest_request(:get, "sg_sst_state_snapshots?select=id,snapshot_name,sha256,raw_bytes,compressed_bytes,total_empresas,total_trabajadores,storage_path,reason,pinned,created_at&order=created_at.desc&limit=#{lim}")
      if res[:ok]
        rows = JSON.parse(res[:body]) rescue []
        { ok: true, snapshots: rows }
      else
        { ok: false, snapshots: [], error: res[:error] }
      end
    end

    def download_snapshot(snapshot_name)
      return { ok: false, error: 'Supabase no está configurado.' } unless enabled?

      safe_name = File.basename(snapshot_name.to_s.strip)
      return { ok: false, error: 'Nombre de snapshot inválido.' } if safe_name.empty?

      res = rest_request(:get, "sg_sst_state_snapshots?snapshot_name=eq.#{URI.encode_www_form_component(safe_name)}&limit=1")
      return { ok: false, error: res[:error] } unless res[:ok]

      rows = JSON.parse(res[:body]) rescue []
      row = rows.first
      return { ok: false, error: "Snapshot '#{safe_name}' no encontrado en Supabase." } unless row

      dl = download_object(row['storage_path'])
      return { ok: false, error: dl[:error] } unless dl[:ok]

      raw_json = gunzip_decompress(dl[:bytes])
      actual_sha = Digest::SHA256.hexdigest(raw_json)
      if row['sha256'] && actual_sha != row['sha256']
        return { ok: false, error: 'Integridad SHA-256 comprometida en snapshot.' }
      end

      parsed = JSON.parse(raw_json.force_encoding('UTF-8'))
      { ok: true, data: parsed, meta: row }
    rescue => e
      { ok: false, error: e.message }
    end

    def download_storage_blob(rel_path)
      return { ok: false, error: 'Supabase no está configurado.' } unless enabled?

      storage_path = "files/#{rel_path.to_s.sub(%r{\A/+}, '')}"
      download_object(storage_path)
    end

    def download_legacy_upload(rel_path)
      return { ok: false, error: 'Supabase no está configurado.' } unless enabled?

      storage_path = "uploads/#{rel_path.to_s.sub(%r{\A/+}, '')}"
      download_object(storage_path)
    end

    private

    def start_background_worker!
      @worker_thread = Thread.new do
        Thread.current.name = 'supabase-sync-worker' if Thread.current.respond_to?(:name=)
        worker_loop
      end
    end

    def worker_loop
      loop do
        state_job = nil
        audit_job = nil
        file_job = nil

        @mutex.synchronize do
          while !@stopping && @pending_state.nil? && @pending_audits.empty? && @pending_files.empty?
            @cv.wait(@mutex, 15)
          end

          state_job = @pending_state
          @pending_state = nil
          audit_job = @pending_audits.shift if state_job.nil? && !@pending_audits.empty?
          file_job = @pending_files.shift if state_job.nil? && audit_job.nil? && !@pending_files.empty?

          break if @stopping && state_job.nil? && audit_job.nil? && file_job.nil?
        end

        if state_job
          process_with_retries('state_sync') do
            sync_state_now!(
              state_job[:json_bytes],
              db_hash: nil,
              source: state_job[:source],
              force_snapshot: state_job[:force_snapshot],
              reason: state_job[:reason]
            )
          end
        elsif audit_job
          process_with_retries('audit_sync', max_attempts: 2) do
            sync_audit_event_now!(audit_job)
          end
        elsif file_job
          process_with_retries('file_sync', max_attempts: 3) do
            if file_job[:op] == :upload
              sync_storage_file_now!(
                file_record: file_job[:file_record],
                blob: file_job[:blob],
                abs_path: file_job[:abs_path]
              )
            else
              sync_file_delete_now!(
                file_id: file_job[:file_id],
                rel_path: file_job[:rel_path],
                deleted_blob: file_job[:deleted_blob]
              )
            end
          end
        end
      end
    rescue => e
      record_error!("Worker loop crash: #{e.message}")
      warn "⚠️ [SUPABASE] Error inesperado en hilo de sincronización: #{e.message}"
    end

    def process_with_retries(label, max_attempts: 3)
      attempt = 0
      while attempt < max_attempts
        attempt += 1
        res = yield
        return res if res.is_a?(Hash) && res[:ok]

        sleep(attempt * 1.5) if attempt < max_attempts && !@stopping
      end
      warn "⚠️ [SUPABASE] Falló #{label} tras #{max_attempts} intentos."
      { ok: false }
    rescue => e
      record_error!("#{label}: #{e.message}")
      warn "⚠️ [SUPABASE] Excepción en #{label}: #{e.message}"
      { ok: false, error: e.message }
    end

    def should_create_snapshot?(sha256)
      @mutex.synchronize do
        return true if @last_snapshot_at.nil?
        return false if @last_snapshot_sha256 == sha256

        elapsed = Time.now.utc - Time.parse(@last_snapshot_at)
        elapsed >= @snapshot_interval_sec
      end
    rescue
      true
    end

    def create_snapshot_now!(gz_bytes:, sha256:, raw_len:, gz_len:, stats:, reason:, pinned: false)
      ts = Time.now.utc.strftime('%Y-%m-%d_%H-%M-%S')
      suffix = reason.to_s == 'auto' ? '' : "_#{reason.to_s.gsub(/[^a-zA-Z0-9_-]/, '')}"
      snap_name = "backup_#{ts}#{suffix}.json.gz"
      storage_path = "backups/snapshots/#{snap_name}"

      up = upload_object(storage_path, gz_bytes, content_type: 'application/gzip')
      return { ok: false, error: up[:error] } unless up[:ok]

      row = {
        snapshot_name: snap_name,
        sha256: sha256,
        raw_bytes: raw_len,
        compressed_bytes: gz_len,
        total_empresas: stats[:empresas],
        total_trabajadores: stats[:trabajadores],
        storage_path: storage_path,
        reason: reason.to_s,
        pinned: pinned == true
      }

      pg = rest_request(
        :post,
        'sg_sst_state_snapshots',
        body: row.to_json,
        extra_headers: { 'Prefer' => 'return=minimal' }
      )
      return { ok: false, error: pg[:error] } unless pg[:ok]

      @mutex.synchronize do
        @last_snapshot_at = Time.now.utc.iso8601
        @last_snapshot_sha256 = sha256
        @total_synced_snapshots += 1
      end

      prune_old_snapshots!
      { ok: true, snapshot_name: snap_name, storage_path: storage_path }
    end

    def prune_old_snapshots!
      res = rest_request(
        :get,
        "sg_sst_state_snapshots?select=id,storage_path&pinned=eq.false&order=created_at.desc&offset=#{@snapshot_keep}&limit=50"
      )
      return unless res[:ok]

      stale = JSON.parse(res[:body]) rescue []
      return if stale.empty?

      paths = stale.map { |r| r['storage_path'] }.compact
      delete_objects(paths) unless paths.empty?

      ids = stale.map { |r| r['id'].to_i }.select { |i| i > 0 }
      return if ids.empty?

      rest_request(:delete, "sg_sst_state_snapshots?id=in.(#{ids.join(',')})")
    rescue => e
      warn "⚠️ [SUPABASE] Aviso al purgar snapshots antiguos: #{e.message}"
    end

    def extract_db_stats(db_hash)
      if db_hash.is_a?(Hash)
        {
          empresas: Array(db_hash['empresas']).size,
          trabajadores: Array(db_hash['trabajadores']).size,
          evidencias: Array(db_hash['evidencias']).size,
          db_updated_at: db_hash['updatedAt']
        }
      else
        { empresas: 0, trabajadores: 0, evidencias: 0, db_updated_at: nil }
      end
    end

    def record_error!(msg)
      @mutex.synchronize do
        @last_error = msg.to_s[0, 300]
        @last_error_at = Time.now.utc.iso8601
        @total_errors += 1
      end
    end

    def gzip_compress(bytes)
      io = StringIO.new
      io.set_encoding('ASCII-8BIT')
      gz = Zlib::GzipWriter.new(io, Zlib::BEST_COMPRESSION)
      gz.write(bytes)
      gz.close
      io.string.b
    end

    def gunzip_decompress(bytes)
      Zlib::GzipReader.new(StringIO.new(bytes.b)).read.b
    end

    def encode_storage_path(path)
      path.to_s.sub(%r{\A/+}, '').split('/').map { |seg| URI.encode_www_form_component(seg).gsub('+', '%20') }.join('/')
    end

    # -------------------------------------------------------------------------
    # CLIENTE HTTP NATIVO PARA POSTGREST Y SUPABASE STORAGE
    # Compatible con Secret Keys nuevas (sb_secret_...) y Legacy JWT (eyJ...)
    # -------------------------------------------------------------------------
    def auth_headers
      headers = { 'apikey' => @service_role_key }
      # Las llaves nuevas sb_secret_... NO son JWT: enviarlas como Bearer puede causar Invalid JWT.
      # Las llaves legacy (eyJ...) sí requieren Authorization: Bearer.
      unless @service_role_key.start_with?('sb_')
        headers['Authorization'] = "Bearer #{@service_role_key}"
      end
      headers
    end

    def rest_request(method, path_with_query, body: nil, extra_headers: {})
      uri = URI.parse("#{@url}/rest/v1/#{path_with_query.sub(%r{\A/+}, '')}")
      headers = auth_headers.merge(
        'Accept' => 'application/json',
        'Accept-Encoding' => 'identity'
      )
      headers['Content-Type'] = 'application/json' if body
      headers.merge!(extra_headers)
      res = execute_http(uri, method, body: body, headers: headers)
      if res[:ok] && res[:body] && res[:body].bytesize >= 2 && res[:body].getbyte(0) == 0x1f && res[:body].getbyte(1) == 0x8b
        res[:body] = gunzip_decompress(res[:body]).force_encoding('UTF-8')
      end
      res
    end

    def upload_object(storage_path, bytes, content_type: 'application/octet-stream')
      encoded = encode_storage_path(storage_path)
      uri = URI.parse("#{@url}/storage/v1/object/#{URI.encode_www_form_component(@bucket)}/#{encoded}")
      headers = auth_headers.merge(
        'Content-Type' => content_type,
        'x-upsert' => 'true'
      )
      execute_http(uri, :post, body: bytes.b, headers: headers, read_timeout: 45)
    end

    def download_object(storage_path)
      encoded = encode_storage_path(storage_path)
      uri = URI.parse("#{@url}/storage/v1/object/authenticated/#{URI.encode_www_form_component(@bucket)}/#{encoded}")
      headers = auth_headers
      res = execute_http(uri, :get, headers: headers, read_timeout: 45)
      if res[:ok]
        { ok: true, bytes: res[:body].b, content_type: res[:content_type] }
      else
        { ok: false, status: res[:status], error: res[:error] }
      end
    end

    def delete_objects(storage_paths)
      return { ok: true } if storage_paths.nil? || storage_paths.empty?

      uri = URI.parse("#{@url}/storage/v1/object/#{URI.encode_www_form_component(@bucket)}")
      headers = auth_headers.merge('Content-Type' => 'application/json')
      execute_http(uri, :delete, body: { prefixes: storage_paths }.to_json, headers: headers)
    end

    def execute_http(uri, method, body: nil, headers: {}, open_timeout: 10, read_timeout: 25)
      http = Net::HTTP.new(uri.host, uri.port)
      http.use_ssl = (uri.scheme == 'https')
      http.open_timeout = open_timeout
      http.read_timeout = read_timeout

      req_class = case method
                  when :get then Net::HTTP::Get
                  when :post then Net::HTTP::Post
                  when :patch then Net::HTTP::Patch
                  when :put then Net::HTTP::Put
                  when :delete then Net::HTTP::Delete
                  else raise ArgumentError, "Método HTTP no soportado: #{method}"
                  end

      req = req_class.new(uri.request_uri)
      headers.each { |k, v| req[k] = v }
      req.body = body if body

      resp = http.request(req)
      code = resp.code.to_i
      if code >= 200 && code < 300
        { ok: true, status: code, body: resp.body.to_s, content_type: resp['Content-Type'] }
      else
        err_msg = "HTTP #{code}: #{resp.body.to_s[0, 260]}"
        { ok: false, status: code, error: err_msg }
      end
    rescue => e
      { ok: false, status: 0, error: "#{e.class}: #{e.message}" }
    end
  end
end
