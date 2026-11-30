# frozen_string_literal: true

# =============================================================================
# DOCTOR PYME SG-SST - MOTOR CENTRALIZADO DE VALIDACIÓN Y COMPRESIÓN MULTIMEDIA
# Compatible con Ruby 2.6 - 3.2 y Render Starter (512 MB RAM)
#
# Capacidades:
#   - Verificación estricta de magic bytes reales (bloqueo de ejecutables/scripts)
#   - Límites de tamaño por tipo de medio (10 MB imágenes, 15 MB docs/PDF, 50 MB video)
#   - Imágenes/Logos/Firmas/Diagramas -> WebP progresivo (cwebp / libvips) sin EXIF
#   - SVG -> Sanitización estricta anti-XSS + minificación segura
#   - PDF -> Ghostscript (144 DPI, JPEGQ 65, /ebook) + qpdf (--object-streams + linearize)
#   - Video -> FFmpeg H.264 720p CRF 29 AAC 64k +faststart con semáforo 1-a-la-vez (-threads 1)
#   - Tabulares (CSV/XLSX/XLS/JSON) y Ofimática (DOCX/DOC/TXT) -> GZIP nivel 9 en reposo
#     con descompresión transparente bit-a-bit idéntica al descargar
# =============================================================================

require 'open3'
require 'tmpdir'
require 'fileutils'
require 'zlib'
require 'stringio'
require 'digest'
require 'securerandom'
require 'timeout'

module DoctorPyme
  module MediaOptimizer
    class ValidationError < StandardError; end
    class ProcessingError < StandardError; end

    # Semáforo estricto: máximo 1 transcodificación de video simultánea (protección RAM 512 MB Render Starter)
    VIDEO_SEMAPHORE = Mutex.new

    # Límites estrictos de entrada (configurables por entorno)
    MAX_IMAGE_BYTES = (ENV['MAX_IMAGE_UPLOAD_MB'] || 10).to_i * 1024 * 1024
    MAX_DOC_BYTES   = (ENV['MAX_DOC_UPLOAD_MB'] || 15).to_i * 1024 * 1024
    MAX_AUDIO_BYTES = (ENV['MAX_AUDIO_UPLOAD_MB'] || 20).to_i * 1024 * 1024
    MAX_VIDEO_BYTES = (ENV['MAX_VIDEO_UPLOAD_MB'] || 50).to_i * 1024 * 1024

    DANGEROUS_EXTENSIONS = %w[
      .exe .dll .bat .cmd .com .msi .msp .scr .pif .cpl .jar
      .sh .bash .zsh .csh .ksh .fish .ps1 .psm1 .vbs .vbe .wsf .wsh
      .php .phtml .php3 .php4 .php5 .phar .asp .aspx .jsp .cgi .pl .py .rb
      .js .mjs .cjs .html .htm .xhtml .hta .mhtml .swf
      .apk .ipa .dmg .pkg .app .deb .rpm .run .bin .so .dylib .elf
    ].freeze

    # Presets de compresión progresiva de imágenes según categoría funcional
    IMAGE_PROFILES = {
      'photo' => {
        max_dim: 1600,
        fallback_dims: [1600, 1280, 1024],
        target_bytes: 220 * 1024,
        hard_cap_bytes: 250 * 1024,
        qualities: [76, 68, 58, 48],
        preserve_alpha: false
      },
      'evidence' => {
        max_dim: 1600,
        fallback_dims: [1600, 1280, 1024],
        target_bytes: 220 * 1024,
        hard_cap_bytes: 250 * 1024,
        qualities: [76, 68, 58, 48],
        preserve_alpha: false
      },
      'diagram' => {
        max_dim: 1200,
        fallback_dims: [1200, 1024],
        target_bytes: 220 * 1024,
        hard_cap_bytes: 250 * 1024,
        qualities: [78, 70, 60, 50],
        preserve_alpha: true
      },
      'logo' => {
        max_dim: 1200,
        fallback_dims: [1200, 800, 600],
        target_bytes: 65 * 1024,
        hard_cap_bytes: 80 * 1024,
        qualities: [80, 70, 60, 50, 40],
        preserve_alpha: true
      },
      'signature' => {
        max_dim: 800,
        fallback_dims: [800, 600],
        target_bytes: 55 * 1024,
        hard_cap_bytes: 80 * 1024,
        qualities: [80, 68, 56, 45],
        preserve_alpha: true
      }
    }.freeze

    def self.available_tools
      @available_tools ||= begin
        {
          cwebp: find_executable('cwebp'),
          vips: find_executable('vips'),
          vipsthumbnail: find_executable('vipsthumbnail'),
          gs: find_executable('gs'),
          qpdf: find_executable('qpdf'),
          ffmpeg: find_executable('ffmpeg'),
          sips: find_executable('sips'),
          avconvert: find_executable('avconvert')
        }
      end
    end

    def self.reset_tools_cache!
      @available_tools = nil
    end

    def self.find_executable(name)
      search_paths = (ENV['PATH'] || '').split(File::PATH_SEPARATOR) + %w[/usr/local/bin /opt/homebrew/bin /usr/bin /bin]
      search_paths.uniq.each do |dir|
        next if dir.nil? || dir.empty?
        full = File.join(dir, name)
        return full if File.file?(full) && File.executable?(full)
      end
      nil
    end

    # -------------------------------------------------------------------------
    # 1. VERIFICACIÓN DE MAGIC BYTES REALES Y BLOQUEO DE SEGURIDAD
    # -------------------------------------------------------------------------
    def self.inspect_and_validate!(raw_bytes, filename: '', mime_type: '', category: 'evidence')
      bytes = raw_bytes.to_s.b
      raise ValidationError, 'El archivo recibido está vacío (0 bytes).' if bytes.empty?

      ext = File.extname(filename.to_s).downcase
      if DANGEROUS_EXTENSIONS.include?(ext)
        raise ValidationError, "Tipo de archivo bloqueado por seguridad (extensión no permitida: #{ext})."
      end

      head64 = bytes.byteslice(0, 64) || ''.b
      head512 = bytes.byteslice(0, 512) || ''.b

      # Bloqueo estricto de ejecutables y scripts por magic bytes reales
      if head64.start_with?("MZ".b)
        raise ValidationError, 'Archivo bloqueado por seguridad: se detectó firma binaria ejecutable Windows (MZ/PE).'
      end
      if head64.start_with?("\x7FELF".b)
        raise ValidationError, 'Archivo bloqueado por seguridad: se detectó binario ejecutable Linux (ELF).'
      end
      if head64.bytesize >= 4
        magic4 = head64.byteslice(0, 4)
        macho_magics = [
          "\xFE\xED\xFA\xCE".b, "\xFE\xED\xFA\xCF".b,
          "\xCE\xFA\xED\xFE".b, "\xCF\xFA\xED\xFE".b,
          "\xCA\xFE\xBA\xBE".b
        ]
        if macho_magics.include?(magic4)
          raise ValidationError, 'Archivo bloqueado por seguridad: se detectó binario ejecutable Mach-O.'
        end
      end
      if head64.start_with?("#!".b)
        raise ValidationError, 'Archivo bloqueado por seguridad: script ejecutable (#!) no permitido.'
      end

      # Verificar encabezados de scripts web peligrosos (PHP / HTML / JS)
      head_text = head512.encode('UTF-8', 'binary', invalid: :replace, undef: :replace, replace: '').lstrip.downcase
      if head_text.start_with?('<?php') || head_text.include?('<?php ')
        raise ValidationError, 'Archivo bloqueado por seguridad: código PHP detectado.'
      end
      if head_text.start_with?('<!doctype html', '<html', '<script')
        raise ValidationError, 'Archivo bloqueado por seguridad: documento HTML/Script no permitido.'
      end

      detected = detect_real_format(bytes, ext, mime_type.to_s.downcase)
      unless detected
        raise ValidationError, "Formato de archivo no soportado o firma binaria no reconocida (#{ext.empty? ? mime_type : ext})."
      end

      # Validar límites de tamaño según familia real
      max_allowed, label = case detected[:family]
                           when :image, :svg then [MAX_IMAGE_BYTES, "imágenes (#{MAX_IMAGE_BYTES / 1024 / 1024} MB)"]
                           when :video       then [MAX_VIDEO_BYTES, "videos (#{MAX_VIDEO_BYTES / 1024 / 1024} MB)"]
                           when :audio       then [MAX_AUDIO_BYTES, "audios (#{MAX_AUDIO_BYTES / 1024 / 1024} MB)"]
                           else                   [MAX_DOC_BYTES, "documentos/PDF (#{MAX_DOC_BYTES / 1024 / 1024} MB)"]
                           end

      if bytes.bytesize > max_allowed
        mb = (bytes.bytesize / 1024.0 / 1024.0).round(2)
        raise ValidationError, "El archivo pesa #{mb} MB y supera el límite permitido para #{label}."
      end

      detected.merge(original_bytes: bytes.bytesize, original_ext: ext)
    end

    def self.detect_real_format(bytes, ext, mime_hint)
      # Imágenes raster
      return { format: :jpeg, family: :image, mime: 'image/jpeg', ext: '.jpg' }  if bytes.start_with?("\xFF\xD8\xFF".b)
      return { format: :png,  family: :image, mime: 'image/png',  ext: '.png' }  if bytes.start_with?("\x89PNG\r\n\x1A\n".b)
      return { format: :webp, family: :image, mime: 'image/webp', ext: '.webp' } if bytes.bytesize >= 12 && bytes.byteslice(0, 4) == 'RIFF'.b && bytes.byteslice(8, 4) == 'WEBP'.b
      return { format: :gif,  family: :image, mime: 'image/gif',  ext: '.gif' }  if bytes.start_with?('GIF87a'.b, 'GIF89a'.b)
      return { format: :bmp,  family: :image, mime: 'image/bmp',  ext: '.bmp' }  if bytes.start_with?('BM'.b)

      # PDF (permitir hasta 1024 bytes de cabecera/BOM según especificación PDF)
      pdf_window = bytes.byteslice(0, 1024) || ''.b
      if pdf_window.include?('%PDF-'.b)
        return { format: :pdf, family: :pdf, mime: 'application/pdf', ext: '.pdf' }
      end

      # Contenedores ISO BMFF (ftyp): HEIC/AVIF vs MP4/MOV/M4V vs M4A
      if bytes.bytesize >= 12 && bytes.byteslice(4, 4) == 'ftyp'.b
        brand = (bytes.byteslice(8, 4) || ''.b).downcase
        compat = (bytes.byteslice(8, 28) || ''.b).downcase
        if %w[heic heix hevc hevx mif1 msf1].include?(brand) || compat.include?('heic')
          return { format: :heic, family: :image, mime: 'image/heic', ext: '.heic' }
        elsif %w[avif avis].include?(brand) || compat.include?('avif')
          return { format: :avif, family: :image, mime: 'image/avif', ext: '.avif' }
        elsif brand == 'm4a ' || ext == '.m4a'
          return { format: :m4a, family: :audio, mime: 'audio/mp4', ext: '.m4a' }
        else
          return { format: :mp4, family: :video, mime: 'video/mp4', ext: '.mp4' }
        end
      end

      # Video WebM / MKV (EBML)
      if bytes.start_with?("\x1A\x45\xDF\xA3".b)
        is_mkv = ext == '.mkv' || mime_hint.include?('matroska')
        return { format: (is_mkv ? :mkv : :webm), family: :video, mime: (is_mkv ? 'video/x-matroska' : 'video/webm'), ext: (is_mkv ? '.mkv' : '.webm') }
      end

      # RIFF AVI / WAV
      if bytes.bytesize >= 12 && bytes.byteslice(0, 4) == 'RIFF'.b
        sub = bytes.byteslice(8, 4)
        return { format: :avi, family: :video, mime: 'video/x-msvideo', ext: '.avi' } if sub == 'AVI '.b
        return { format: :wav, family: :audio, mime: 'audio/wav', ext: '.wav' } if sub == 'WAVE'.b
      end

      # Audio MP3 / OGG / FLAC
      if bytes.start_with?('ID3'.b) || (bytes.bytesize >= 2 && bytes.getbyte(0) == 0xFF && (bytes.getbyte(1) & 0xE0) == 0xE0 && %w[.mp3].include?(ext))
        return { format: :mp3, family: :audio, mime: 'audio/mpeg', ext: '.mp3' }
      end
      return { format: :ogg,  family: :audio, mime: 'audio/ogg',  ext: '.ogg' }  if bytes.start_with?('OggS'.b)
      return { format: :flac, family: :audio, mime: 'audio/flac', ext: '.flac' } if bytes.start_with?('fLaC'.b)

      # Ofimática basada en ZIP (XLSX / DOCX / ODT / ODS / PPTX)
      if bytes.start_with?("PK\x03\x04".b, "PK\x05\x06".b)
        if ext == '.xlsx' || mime_hint.include?('spreadsheetml') || bytes.include?('xl/workbook.xml'.b)
          return { format: :xlsx, family: :tabular, mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', ext: '.xlsx' }
        elsif ext == '.docx' || mime_hint.include?('wordprocessingml') || bytes.include?('word/document.xml'.b)
          return { format: :docx, family: :office, mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', ext: '.docx' }
        elsif ext == '.pptx' || mime_hint.include?('presentationml') || bytes.include?('ppt/presentation.xml'.b)
          return { format: :pptx, family: :office, mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', ext: '.pptx' }
        elsif ext == '.zip' || mime_hint.include?('zip')
          return { format: :zip, family: :office, mime: 'application/zip', ext: '.zip' }
        end
      end

      # Ofimática Legacy OLE2 (XLS / DOC)
      if bytes.start_with?("\xD0\xCF\x11\xE0\xA1\xB1\x1A\xE1".b)
        if ext == '.xls' || mime_hint.include?('ms-excel')
          return { format: :xls, family: :tabular, mime: 'application/vnd.ms-excel', ext: '.xls' }
        else
          return { format: :doc, family: :office, mime: 'application/msword', ext: '.doc' }
        end
      end

      # Formatos de texto (SVG / CSV / JSON / TXT): rechazar binarios con NUL
      unless bytes.include?("\x00".b)
        sample = (bytes.byteslice(0, 4096) || ''.b).encode('UTF-8', 'binary', invalid: :replace, undef: :replace, replace: '')
        sample_stripped = sample.sub(/\A\uFEFF/, '').lstrip
        if sample_stripped.downcase.include?('<svg') && (ext == '.svg' || mime_hint.include?('svg') || sample_stripped.start_with?('<svg', '<?xml'))
          return { format: :svg, family: :svg, mime: 'image/svg+xml', ext: '.svg' }
        end
        if ext == '.json' || mime_hint.include?('json') || ((sample_stripped.start_with?('{', '[')) && ext.empty?)
          return { format: :json, family: :tabular, mime: 'application/json', ext: '.json' }
        end
        if ext == '.csv' || mime_hint.include?('csv')
          return { format: :csv, family: :tabular, mime: 'text/csv', ext: '.csv' }
        end
        if ext == '.txt' || ext == '.log' || mime_hint.start_with?('text/plain')
          return { format: :txt, family: :office, mime: 'text/plain', ext: '.txt' }
        end
      end

      nil
    end

    # -------------------------------------------------------------------------
    # 2. PIPELINE PRINCIPAL DE OPTIMIZACIÓN
    # -------------------------------------------------------------------------
    def self.optimize!(raw_bytes, filename: '', mime_type: '', category: 'evidence')
      info = inspect_and_validate!(raw_bytes, filename: filename, mime_type: mime_type, category: category)
      bytes = raw_bytes.to_s.b
      cat = normalize_category(category)

      result = case info[:family]
               when :image
                 optimize_image(bytes, info, cat)
               when :svg
                 optimize_svg(bytes, info)
               when :pdf
                 optimize_pdf(bytes, info)
               when :video
                 optimize_video(bytes, info)
               when :audio
                 optimize_audio(bytes, info)
               when :tabular, :office
                 optimize_compressible_document(bytes, info)
               else
                 build_passthrough_result(bytes, info)
               end

      orig_sz = bytes.bytesize
      opt_sz = result[:disk_bytes].bytesize
      savings_bytes = [orig_sz - opt_sz, 0].max
      savings_pct = orig_sz > 0 ? ((savings_bytes.to_f / orig_sz) * 100.0).round(1) : 0.0

      result.merge(
        original_bytes: orig_sz,
        optimized_bytes: result[:logical_bytes_size] || opt_sz,
        disk_bytes_size: opt_sz,
        savings_bytes: savings_bytes,
        savings_pct: savings_pct,
        family: info[:family].to_s,
        detected_format: info[:format].to_s,
        category: cat
      )
    end

    def self.normalize_category(category)
      c = category.to_s.strip.downcase
      return 'logo' if c.include?('logo')
      return 'signature' if c.include?('sign') || c.include?('firma')
      return 'diagram' if c.include?('diag') || c.include?('mapa') || c.include?('organigrama')
      return 'photo' if c.include?('photo') || c.include?('foto') || c.include?('tree') || c.include?('arbol') || c.include?('maint') || c.include?('tool')
      return 'video' if c.include?('video') || c.include?('training')
      'evidence'
    end

    def self.build_passthrough_result(bytes, info)
      {
        disk_bytes: bytes,
        logical_bytes_size: bytes.bytesize,
        mime_type: info[:mime],
        ext: info[:ext],
        disk_ext: info[:ext],
        storage_encoding: 'identity',
        optimizer: 'passthrough',
        exif_stripped: false
      }
    end

    # -------------------------------------------------------------------------
    # 2A. OPTIMIZACIÓN DE IMÁGENES (WebP progresivo + eliminación de EXIF)
    # -------------------------------------------------------------------------
    def self.optimize_image(bytes, info, category)
      profile = IMAGE_PROFILES[category] || IMAGE_PROFILES['evidence']
      tools = available_tools

      # Si ya es WebP liviano y cumple cuota (p. ej. pre-optimizado en cliente), verificar EXIF y aceptar o recomprimir
      if info[:format] == :webp && bytes.bytesize <= profile[:target_bytes]
        cleaned_webp = strip_webp_metadata_chunks(bytes)
        if cleaned_webp.bytesize <= profile[:hard_cap_bytes]
          return {
            disk_bytes: cleaned_webp,
            logical_bytes_size: cleaned_webp.bytesize,
            mime_type: 'image/webp',
            ext: '.webp',
            disk_ext: '.webp',
            storage_encoding: 'identity',
            optimizer: 'webp_verified_clean',
            exif_stripped: true
          }
        end
      end

      # Motor principal de producción (Docker): libvips / cwebp
      if tools[:cwebp] || tools[:vipsthumbnail]
        res = optimize_image_with_webp_tools(bytes, info, profile, tools)
        return res if res
      end

      # Fallback nativo macOS (sips) para desarrollo local sin cwebp/libvips
      if tools[:sips]
        res = optimize_image_with_sips(bytes, info, profile, tools[:sips])
        return res if res
      end

      # Último fallback en Ruby puro: eliminar EXIF/APP1/COM de JPEG o metadatos no esenciales de PNG
      stripped = if info[:format] == :jpeg
                   strip_jpeg_metadata(bytes)
                 elsif info[:format] == :png
                   strip_png_ancillary_chunks(bytes)
                 else
                   bytes
                 end

      {
        disk_bytes: stripped,
        logical_bytes_size: stripped.bytesize,
        mime_type: info[:mime],
        ext: info[:ext],
        disk_ext: info[:ext],
        storage_encoding: 'identity',
        optimizer: 'ruby_metadata_strip',
        exif_stripped: true
      }
    end

    def self.optimize_image_with_webp_tools(bytes, info, profile, tools)
      Dir.mktmpdir('dp_img_') do |tmp|
        in_path = File.join(tmp, "input#{info[:ext]}")
        File.binwrite(in_path, bytes)

        best_bytes = nil
        best_tool = nil

        profile[:fallback_dims].each do |dim|
          # Preparar entrada redimensionada si está disponible vipsthumbnail (bajo consumo RAM y soporta HEIC/AVIF/JPG/PNG/WebP)
          source_for_cwebp = in_path
          if tools[:vipsthumbnail]
            resized_png = File.join(tmp, "scaled_#{dim}.png")
            vips_cmd = [
              tools[:vipsthumbnail],
              in_path,
              '--size', "#{dim}x#{dim}>",
              '--rotate',
              '-o', "#{resized_png}[strip]"
            ]
            ok, _out, _err = run_cmd_with_timeout(vips_cmd, timeout_sec: 20)
            source_for_cwebp = resized_png if ok && File.exist?(resized_png) && File.size(resized_png) > 0

            # También probar salida WebP directa de vipsthumbnail si no existe cwebp
            unless tools[:cwebp]
              profile[:qualities].each do |q|
                out_webp = File.join(tmp, "vips_#{dim}_#{q}.webp")
                cmd = [
                  tools[:vipsthumbnail],
                  in_path,
                  '--size', "#{dim}x#{dim}>",
                  '--rotate',
                  '-o', "#{out_webp}[Q=#{q},strip]"
                ]
                v_ok, _, _ = run_cmd_with_timeout(cmd, timeout_sec: 20)
                next unless v_ok && File.exist?(out_webp) && File.size(out_webp) > 16
                cand = File.binread(out_webp)
                next unless valid_webp?(cand)
                best_bytes = cand if best_bytes.nil? || cand.bytesize < best_bytes.bytesize
                best_tool = "vipsthumbnail_q#{q}_#{dim}"
                break if cand.bytesize <= profile[:target_bytes]
              end
              break if best_bytes && best_bytes.bytesize <= profile[:hard_cap_bytes]
              next
            end
          end

          next unless tools[:cwebp]

          profile[:qualities].each do |q|
            out_webp = File.join(tmp, "out_#{dim}_#{q}.webp")
            cmd = [
              tools[:cwebp],
              '-quiet',
              '-q', q.to_s,
              '-m', '4',
              '-metadata', 'none'
            ]
            # Si vipsthumbnail no redimensionó previamente, cwebp solo redimensiona si conocemos dimensiones o dejamos que conserve tamaño si es menor
            if source_for_cwebp == in_path
              w, h = probe_image_dimensions(bytes, info[:format])
              if w && h && (w > dim || h > dim)
                if w >= h
                  cmd += ['-resize', dim.to_s, '0']
                else
                  cmd += ['-resize', '0', dim.to_s]
                end
              end
            end
            cmd += [source_for_cwebp, '-o', out_webp]

            c_ok, _, _ = run_cmd_with_timeout(cmd, timeout_sec: 20)
            next unless c_ok && File.exist?(out_webp) && File.size(out_webp) > 16
            cand = File.binread(out_webp)
            next unless valid_webp?(cand)
            best_bytes = cand if best_bytes.nil? || cand.bytesize < best_bytes.bytesize
            best_tool = "cwebp_q#{q}_#{dim}"
            break if cand.bytesize <= profile[:target_bytes]
          end

          break if best_bytes && best_bytes.bytesize <= profile[:hard_cap_bytes]
        end

        return nil unless best_bytes

        # Nunca agrandar innecesariamente si ya era WebP más pequeño y limpio
        if info[:format] == :webp && bytes.bytesize < best_bytes.bytesize
          cleaned = strip_webp_metadata_chunks(bytes)
          return {
            disk_bytes: cleaned,
            logical_bytes_size: cleaned.bytesize,
            mime_type: 'image/webp',
            ext: '.webp',
            disk_ext: '.webp',
            storage_encoding: 'identity',
            optimizer: 'webp_kept_smaller',
            exif_stripped: true
          }
        end

        {
          disk_bytes: best_bytes,
          logical_bytes_size: best_bytes.bytesize,
          mime_type: 'image/webp',
          ext: '.webp',
          disk_ext: '.webp',
          storage_encoding: 'identity',
          optimizer: best_tool,
          exif_stripped: true
        }
      end
    end

    def self.optimize_image_with_sips(bytes, info, profile, sips_bin)
      return nil if info[:format] == :webp # sips no codifica WebP nativamente en versiones viejas
      Dir.mktmpdir('dp_sips_') do |tmp|
        in_path = File.join(tmp, "in#{info[:ext]}")
        File.binwrite(in_path, bytes)

        keep_png = profile[:preserve_alpha] && info[:format] == :png
        out_ext = keep_png ? '.png' : '.jpg'
        out_mime = keep_png ? 'image/png' : 'image/jpeg'
        sips_fmt = keep_png ? 'png' : 'jpeg'

        best_bytes = nil
        profile[:fallback_dims].each do |dim|
          qualities = keep_png ? [80] : [72, 60, 48]
          qualities.each do |q|
            out_path = File.join(tmp, "out_#{dim}_#{q}#{out_ext}")
            cmd = [sips_bin, '-Z', dim.to_s, '-s', 'format', sips_fmt]
            cmd += ['-s', 'formatOptions', q.to_s] unless keep_png
            cmd += [in_path, '--out', out_path]
            ok, _, _ = run_cmd_with_timeout(cmd, timeout_sec: 15)
            next unless ok && File.exist?(out_path) && File.size(out_path) > 16
            cand = File.binread(out_path)
            cand = keep_png ? strip_png_ancillary_chunks(cand) : strip_jpeg_metadata(cand)
            best_bytes = cand if best_bytes.nil? || cand.bytesize < best_bytes.bytesize
            break if cand.bytesize <= profile[:target_bytes]
          end
          break if best_bytes && best_bytes.bytesize <= profile[:hard_cap_bytes]
        end

        return nil unless best_bytes
        if best_bytes.bytesize >= bytes.bytesize
          stripped = info[:format] == :jpeg ? strip_jpeg_metadata(bytes) : (info[:format] == :png ? strip_png_ancillary_chunks(bytes) : bytes)
          return {
            disk_bytes: stripped,
            logical_bytes_size: stripped.bytesize,
            mime_type: info[:mime],
            ext: info[:ext],
            disk_ext: info[:ext],
            storage_encoding: 'identity',
            optimizer: 'sips_metadata_strip',
            exif_stripped: true
          }
        end

        {
          disk_bytes: best_bytes,
          logical_bytes_size: best_bytes.bytesize,
          mime_type: out_mime,
          ext: out_ext,
          disk_ext: out_ext,
          storage_encoding: 'identity',
          optimizer: "sips_#{sips_fmt}",
          exif_stripped: true
        }
      end
    end

    def self.valid_webp?(bytes)
      bytes.bytesize >= 16 && bytes.byteslice(0, 4) == 'RIFF'.b && bytes.byteslice(8, 4) == 'WEBP'.b
    end

    # Elimina bloques EXIF/XMP/ICCP de un archivo WebP sin recodificar los píxeles
    def self.strip_webp_metadata_chunks(bytes)
      return bytes unless valid_webp?(bytes)
      pos = 12
      len = bytes.bytesize
      kept = ''.b
      stripped_any = false
      while pos + 8 <= len
        fourcc = bytes.byteslice(pos, 4)
        chunk_size = bytes.byteslice(pos + 4, 4).unpack1('V')
        padded = chunk_size + (chunk_size.odd? ? 1 : 0)
        break if pos + 8 + chunk_size > len
        if %w[EXIF XMP\  ICCP].include?(fourcc)
          stripped_any = true
        else
          chunk_bytes = bytes.byteslice(pos, 8 + [padded, len - pos - 8].min)
          kept << chunk_bytes
        end
        pos += 8 + padded
      end
      return bytes unless stripped_any && !kept.empty?
      # Actualizar flags en VP8X si existe (quitar bits ICCP/EXIF/XMP: bits 5,3,2 -> máscara 0x13)
      if kept.bytesize >= 18 && kept.byteslice(0, 4) == 'VP8X'.b
        flags = kept.getbyte(8)
        kept.setbyte(8, flags & 0xD3)
      end
      riff_size = 4 + kept.bytesize
      'RIFF'.b + [riff_size].pack('V') + 'WEBP'.b + kept
    rescue
      bytes
    end

    # Elimina segmentos APP1 (EXIF/XMP), APP2 (ICC), APP12, APP13 (IPTC) y COM de un JPEG
    def self.strip_jpeg_metadata(bytes)
      return bytes unless bytes.start_with?("\xFF\xD8".b)
      out = "\xFF\xD8".b
      pos = 2
      len = bytes.bytesize
      while pos < len
        break unless bytes.getbyte(pos) == 0xFF
        while pos < len && bytes.getbyte(pos) == 0xFF
          pos += 1
        end
        break if pos >= len
        marker = bytes.getbyte(pos)
        pos += 1
        # SOS (Start of Scan): copiar el resto del stream de imagen hasta EOF
        if marker == 0xDA
          out << "\xFF\xDA".b
          out << bytes.byteslice(pos, len - pos)
          break
        elsif marker == 0xD9 # EOI
          out << "\xFF\xD9".b
          break
        elsif (marker >= 0xD0 && marker <= 0xD7) || marker == 0x01
          out << "\xFF".b << marker.chr(Encoding::ASCII_8BIT)
          next
        end
        break if pos + 2 > len
        seg_len = bytes.byteslice(pos, 2).unpack1('n')
        break if seg_len < 2 || pos + seg_len > len
        # Descartar APP1..APP15 (excepto APP0 JFIF) y COM (0xFE)
        unless (marker >= 0xE1 && marker <= 0xEF) || marker == 0xFE
          out << "\xFF".b << marker.chr(Encoding::ASCII_8BIT)
          out << bytes.byteslice(pos, seg_len)
        end
        pos += seg_len
      end
      out.bytesize > 16 ? out : bytes
    rescue
      bytes
    end

    # Elimina chunks auxiliares (eXIf, tEXt, zTXt, iTXt, pHYs, tIME, iCCP) de PNG preservando transparencia (tRNS/IHDR/PLTE/IDAT/IEND)
    def self.strip_png_ancillary_chunks(bytes)
      sig = "\x89PNG\r\n\x1A\n".b
      return bytes unless bytes.start_with?(sig)
      out = sig.dup
      pos = 8
      len = bytes.bytesize
      keep_types = %w[IHDR PLTE IDAT IEND tRNS].freeze
      while pos + 12 <= len
        chunk_len = bytes.byteslice(pos, 4).unpack1('N')
        chunk_type = bytes.byteslice(pos + 4, 4)
        total = 12 + chunk_len
        break if pos + total > len
        out << bytes.byteslice(pos, total) if keep_types.include?(chunk_type)
        pos += total
        break if chunk_type == 'IEND'
      end
      out.bytesize > 32 ? out : bytes
    rescue
      bytes
    end

    # Lectura rápida de ancho x alto para PNG/JPEG sin cargar librerías pesadas
    def self.probe_image_dimensions(bytes, format)
      case format
      when :png
        return nil if bytes.bytesize < 24
        w, h = bytes.byteslice(16, 8).unpack('NN')
        [w, h]
      when :jpeg
        pos = 2
        len = bytes.bytesize
        while pos + 4 < len
          break unless bytes.getbyte(pos) == 0xFF
          pos += 1 while pos < len && bytes.getbyte(pos) == 0xFF
          break if pos >= len
          marker = bytes.getbyte(pos)
          pos += 1
          break if marker == 0xDA || marker == 0xD9
          break if pos + 2 > len
          seg_len = bytes.byteslice(pos, 2).unpack1('n')
          if [0xC0, 0xC1, 0xC2, 0xC3].include?(marker) && pos + 7 <= len
            h, w = bytes.byteslice(pos + 3, 4).unpack('nn')
            return [w, h]
          end
          pos += seg_len
        end
        nil
      else
        nil
      end
    rescue
      nil
    end

    # -------------------------------------------------------------------------
    # 2B. SANITIZACIÓN ESTRICTA ANTI-XSS Y MINIFICACIÓN DE SVG
    # -------------------------------------------------------------------------
    def self.optimize_svg(bytes, _info)
      svg = bytes.encode('UTF-8', 'binary', invalid: :replace, undef: :replace, replace: '')
      # Eliminar bloques peligrosos
      svg = svg.gsub(%r{<script\b[^>]*>.*?</script>}im, '')
      svg = svg.gsub(%r{<foreignObject\b[^>]*>.*?</foreignObject>}im, '')
      svg = svg.gsub(%r{<(iframe|object|embed|applet|meta|link)\b[^>]*>.*?</\1>}im, '')
      svg = svg.gsub(%r{<(script|iframe|object|embed|applet|meta|link)\b[^>]*/?>}im, '')
      # Eliminar manejadores de eventos inline (onload=, onclick=, onerror=, etc.)
      svg = svg.gsub(/\s+on[a-z0-9_-]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/i, '')
      # Bloquear esquemas javascript:, vbscript:, data:text/html en href / xlink:href / src / style
      svg = svg.gsub(/(href|xlink:href|src)\s*=\s*(["'])\s*(?:javascript:|vbscript:|data:\s*text\/html)[^"']*\2/i, '\1=""')
      svg = svg.gsub(/url\(\s*['"]?\s*javascript:[^)]*\)/i, 'none')
      svg = svg.gsub(/expression\s*\([^)]*\)/i, '')
      # Minificación segura: comentarios XML y espacios redundantes
      svg = svg.gsub(/<!--.*?-->/m, '')
      svg = svg.gsub(/>\s+</, '><')
      svg = svg.gsub(/[ \t]{2,}/, ' ').strip

      raise ValidationError, 'El archivo SVG no contiene un nodo <svg> válido tras sanitización.' unless svg.downcase.include?('<svg')

      out_bytes = svg.b
      {
        disk_bytes: out_bytes,
        logical_bytes_size: out_bytes.bytesize,
        mime_type: 'image/svg+xml',
        ext: '.svg',
        disk_ext: '.svg',
        storage_encoding: 'identity',
        optimizer: 'svg_sanitize_minify',
        exif_stripped: true
      }
    end

    # -------------------------------------------------------------------------
    # 2C. OPTIMIZACIÓN DE DOCUMENTOS PDF (Ghostscript + qpdf + fallback Flate)
    # -------------------------------------------------------------------------
    def self.optimize_pdf(bytes, info)
      tools = available_tools
      best = bytes
      opt_name = 'pdf_passthrough'

      if tools[:gs] || tools[:qpdf]
        Dir.mktmpdir('dp_pdf_') do |tmp|
          in_pdf = File.join(tmp, 'in.pdf')
          gs_pdf = File.join(tmp, 'gs.pdf')
          qpdf_pdf = File.join(tmp, 'qpdf.pdf')
          File.binwrite(in_pdf, bytes)

          current_pdf = in_pdf

          if tools[:gs]
            gs_cmd = [
              tools[:gs],
              '-sDEVICE=pdfwrite',
              '-dCompatibilityLevel=1.5',
              '-dPDFSETTINGS=/ebook',
              '-dNOPAUSE',
              '-dQUIET',
              '-dBATCH',
              '-dSAFER',
              '-dNumRenderingThreads=1',
              '-dBufferSpace=16000000',
              '-dDetectDuplicateImages=true',
              '-dCompressFonts=true',
              '-dSubsetFonts=true',
              '-dDownsampleColorImages=true',
              '-dColorImageDownsampleType=/Bicubic',
              '-dColorImageResolution=144',
              '-dDownsampleGrayImages=true',
              '-dGrayImageDownsampleType=/Bicubic',
              '-dGrayImageResolution=144',
              '-dDownsampleMonoImages=true',
              '-dMonoImageDownsampleType=/Subsample',
              '-dMonoImageResolution=200',
              '-dAutoFilterColorImages=false',
              '-dColorImageFilter=/DCTEncode',
              '-dJPEGQ=65',
              '-dAutoFilterGrayImages=false',
              '-dGrayImageFilter=/DCTEncode',
              "-sOutputFile=#{gs_pdf}",
              in_pdf
            ]
            ok, _, _ = run_cmd_with_timeout(gs_cmd, timeout_sec: 45)
            if ok && File.exist?(gs_pdf) && File.size(gs_pdf) > 64
              gs_bytes = File.binread(gs_pdf)
              if valid_pdf?(gs_bytes)
                current_pdf = gs_pdf
                if gs_bytes.bytesize < best.bytesize
                  best = gs_bytes
                  opt_name = 'ghostscript_ebook_144dpi'
                end
              end
            end
          end

          if tools[:qpdf]
            qpdf_cmd = [
              tools[:qpdf],
              '--object-streams=generate',
              '--recompress-flate',
              '--compression-level=9',
              '--linearize',
              current_pdf,
              qpdf_pdf
            ]
            ok, _, _ = run_cmd_with_timeout(qpdf_cmd, timeout_sec: 30)
            if ok && File.exist?(qpdf_pdf) && File.size(qpdf_pdf) > 64
              q_bytes = File.binread(qpdf_pdf)
              if valid_pdf?(q_bytes) && q_bytes.bytesize < best.bytesize
                best = q_bytes
                opt_name = (current_pdf == gs_pdf ? 'ghostscript+qpdf' : 'qpdf_linearize')
              end
            end
          end
        end
      else
        # Fallback en Ruby puro (cuando gs/qpdf no están instalados en desarrollo local):
        # Comprime streams PDF sin filtro con FlateDecode nivel 9 preservando %PDF- íntegro
        flated = compress_uncompressed_pdf_streams(bytes)
        if valid_pdf?(flated) && flated.bytesize < best.bytesize
          best = flated
          opt_name = 'ruby_pdf_flate9'
        end
      end

      {
        disk_bytes: best,
        logical_bytes_size: best.bytesize,
        mime_type: info[:mime],
        ext: '.pdf',
        disk_ext: '.pdf',
        storage_encoding: 'identity',
        optimizer: opt_name,
        exif_stripped: true
      }
    end

    def self.valid_pdf?(bytes)
      return false if bytes.nil? || bytes.bytesize < 16
      head = bytes.byteslice(0, 1024) || ''.b
      tail = bytes.byteslice([bytes.bytesize - 1024, 0].max, 1024) || ''.b
      head.include?('%PDF-'.b) && tail.include?('%%EOF'.b)
    end

    # Compresor seguro de streams PDF sin filtro para fallback local (solo reescribe objetos limpios con xref reconstruida)
    def self.compress_uncompressed_pdf_streams(bytes)
      return bytes unless valid_pdf?(bytes)
      # Solo aplicar si existen streams grandes sin /Filter
      return bytes unless bytes.include?('stream'.b)
      obj_regex = /(\d+)\s+(\d+)\s+obj\b(.*?)endobj/m
      matches = []
      bytes.scan(obj_regex) { matches << Regexp.last_match }
      return bytes if matches.empty?

      rebuilt_any = false
      new_objs = []
      matches.each do |m|
        obj_num = m[1].to_i
        gen_num = m[2].to_i
        body = m[3]
        if body =~ /\A(\s*<<.*?>>)\s*stream\r?\n(.*?)\r?\nendstream\s*\z/m
          dict = Regexp.last_match(1)
          stream_data = Regexp.last_match(2)
          if !dict.include?('/Filter'.b) && stream_data.bytesize > 1024
            compressed = Zlib::Deflate.deflate(stream_data, Zlib::BEST_COMPRESSION)
            if compressed.bytesize < stream_data.bytesize * 0.90
              new_dict = dict.sub(%r{/Length\s+\d+}, "/Length #{compressed.bytesize}")
              new_dict = new_dict.sub(/>>\s*\z/, " /Filter /FlateDecode >>")
              body = "#{new_dict}\nstream\n#{compressed}\nendstream\n".b
              rebuilt_any = true
            end
          end
        end
        new_objs << [obj_num, gen_num, body]
      end

      return bytes unless rebuilt_any

      # Extraer diccionario trailer original
      trailer_match = bytes.match(/trailer\s*(<<.*?>>)/m)
      return bytes unless trailer_match
      trailer_dict = trailer_match[1]

      out = "%PDF-1.5\n%\xE2\xE3\xCF\xD3\n".b
      offsets = {}
      max_obj = 0
      new_objs.each do |num, gen, body|
        max_obj = num if num > max_obj
        offsets[num] = [out.bytesize, gen]
        out << "#{num} #{gen} obj".b << body << "endobj\n".b
      end

      xref_pos = out.bytesize
      out << "xref\n0 #{max_obj + 1}\n0000000000 65535 f \n".b
      (1..max_obj).each do |n|
        if offsets[n]
          out << format("%010d %05d n \n", offsets[n][0], offsets[n][1]).b
        else
          out << "0000000000 65535 f \n".b
        end
      end
      size_updated = trailer_dict.sub(%r{/Size\s+\d+}, "/Size #{max_obj + 1}")
      out << "trailer\n".b << size_updated << "\nstartxref\n#{xref_pos}\n%%EOF\n".b
      out
    rescue
      bytes
    end

    # -------------------------------------------------------------------------
    # 2D. OPTIMIZACIÓN DE VIDEO (FFmpeg H.264 720p +faststart, Semáforo 1-a-la-vez)
    # -------------------------------------------------------------------------
    def self.optimize_video(bytes, info)
      tools = available_tools
      unless tools[:ffmpeg] || tools[:avconvert]
        return build_passthrough_result(bytes, info)
      end

      VIDEO_SEMAPHORE.synchronize do
        Dir.mktmpdir('dp_vid_') do |tmp|
          in_path = File.join(tmp, "input#{info[:ext]}")
          out_path = File.join(tmp, 'output.mp4')
          File.binwrite(in_path, bytes)

          if tools[:ffmpeg]
            cmd = [
              tools[:ffmpeg],
              '-y',
              '-hide_banner',
              '-loglevel', 'error',
              '-i', in_path,
              '-threads', '1',
              '-vf', "scale=-2:'min(720,ih)'",
              '-r', '24',
              '-c:v', 'libx264',
              '-preset', 'veryfast',
              '-crf', '29',
              '-pix_fmt', 'yuv420p',
              '-maxrate', '900k',
              '-bufsize', '1800k',
              '-c:a', 'aac',
              '-b:a', '64k',
              '-ac', '1',
              '-movflags', '+faststart',
              '-map_metadata', '-1',
              out_path
            ]
            ok, _, _ = run_cmd_with_timeout(cmd, timeout_sec: 120)
            if ok && File.exist?(out_path) && File.size(out_path) > 64
              out_bytes = File.binread(out_path)
              if valid_mp4?(out_bytes) && (out_bytes.bytesize < bytes.bytesize || info[:format] != :mp4)
                return {
                  disk_bytes: out_bytes,
                  logical_bytes_size: out_bytes.bytesize,
                  mime_type: 'video/mp4',
                  ext: '.mp4',
                  disk_ext: '.mp4',
                  storage_encoding: 'identity',
                  optimizer: 'ffmpeg_h264_720p_faststart',
                  exif_stripped: true
                }
              end
            end
          elsif tools[:avconvert]
            # Fallback macOS nativo (avconvert habilita fast-start por defecto: moov antes de mdat)
            best_av = nil
            %w[Preset1280x720 Preset960x540].each do |preset|
              cand_path = File.join(tmp, "out_#{preset}.mp4")
              cmd = [
                tools[:avconvert],
                '--source', in_path,
                '--preset', preset,
                '--output', cand_path,
                '--replace'
              ]
              ok, _, _ = run_cmd_with_timeout(cmd, timeout_sec: 90)
              next unless ok && File.exist?(cand_path) && File.size(cand_path) > 64
              cand_bytes = File.binread(cand_path)
              next unless valid_mp4?(cand_bytes)
              best_av = cand_bytes if best_av.nil? || cand_bytes.bytesize < best_av.bytesize
              break if best_av.bytesize < bytes.bytesize * 0.55
            end
            if best_av && best_av.bytesize < bytes.bytesize
              return {
                disk_bytes: best_av,
                logical_bytes_size: best_av.bytesize,
                mime_type: 'video/mp4',
                ext: '.mp4',
                disk_ext: '.mp4',
                storage_encoding: 'identity',
                optimizer: 'avconvert_h264_720p_faststart',
                exif_stripped: true
              }
            end
          end

          build_passthrough_result(bytes, info)
        end
      end
    end

    def self.valid_mp4?(bytes)
      bytes.bytesize >= 12 && bytes.byteslice(4, 4) == 'ftyp'.b
    end

    # -------------------------------------------------------------------------
    # 2E. OPTIMIZACIÓN DE AUDIO
    # -------------------------------------------------------------------------
    def self.optimize_audio(bytes, info)
      tools = available_tools
      if tools[:ffmpeg] && bytes.bytesize > 64 * 1024
        Dir.mktmpdir('dp_aud_') do |tmp|
          in_path = File.join(tmp, "in#{info[:ext]}")
          out_path = File.join(tmp, 'out.m4a')
          File.binwrite(in_path, bytes)
          cmd = [
            tools[:ffmpeg], '-y', '-hide_banner', '-loglevel', 'error',
            '-i', in_path, '-threads', '1',
            '-c:a', 'aac', '-b:a', '64k', '-ac', '1',
            '-movflags', '+faststart', '-map_metadata', '-1',
            out_path
          ]
          ok, _, _ = run_cmd_with_timeout(cmd, timeout_sec: 45)
          if ok && File.exist?(out_path) && File.size(out_path) > 32
            out_bytes = File.binread(out_path)
            if out_bytes.bytesize < bytes.bytesize
              return {
                disk_bytes: out_bytes,
                logical_bytes_size: out_bytes.bytesize,
                mime_type: 'audio/mp4',
                ext: '.m4a',
                disk_ext: '.m4a',
                storage_encoding: 'identity',
                optimizer: 'ffmpeg_aac_64k',
                exif_stripped: true
              }
            end
          end
        end
      end
      optimize_compressible_document(bytes, info)
    end

    # -------------------------------------------------------------------------
    # 2F. TABULARES (CSV/XLSX/XLS/JSON) Y OFIMÁTICA (DOCX/DOC/TXT) -> GZIP-9
    # Garantiza descarga 100% bit-a-bit idéntica al descomprimir al vuelo
    # -------------------------------------------------------------------------
    def self.optimize_compressible_document(bytes, info)
      gz_io = StringIO.new
      gz_io.set_encoding('ASCII-8BIT')
      gz = Zlib::GzipWriter.new(gz_io, Zlib::BEST_COMPRESSION)
      gz.mtime = 0 # Determinista para deduplicación SHA-256 consistente
      gz.write(bytes)
      gz.close
      gz_bytes = gz_io.string.b

      if gz_bytes.bytesize < bytes.bytesize
        {
          disk_bytes: gz_bytes,
          logical_bytes_size: bytes.bytesize,
          mime_type: info[:mime],
          ext: info[:ext],
          disk_ext: "#{info[:ext]}.gz",
          storage_encoding: 'gzip',
          optimizer: 'gzip_level_9',
          exif_stripped: false
        }
      else
        build_passthrough_result(bytes, info)
      end
    end

    # -------------------------------------------------------------------------
    # UTILIDAD: EJECUCIÓN SEGURA DE SUBPROCESOS CON TIMEOUT Y LIMPIEZA DE PID
    # -------------------------------------------------------------------------
    def self.run_cmd_with_timeout(cmd, timeout_sec: 30)
      stdout_str = ''.b
      stderr_str = ''.b
      status = nil

      Open3.popen3(*cmd) do |stdin, stdout, stderr, wait_thr|
        stdin.close
        pid = wait_thr.pid
        out_reader = Thread.new { stdout.read.to_s.b rescue ''.b }
        err_reader = Thread.new { stderr.read.to_s.b rescue ''.b }

        joined = wait_thr.join(timeout_sec)
        if joined.nil?
          begin
            Process.kill('TERM', pid)
          rescue Errno::ESRCH, Errno::EPERM
          end
          unless wait_thr.join(2)
            begin
              Process.kill('KILL', pid)
            rescue Errno::ESRCH, Errno::EPERM
            end
            wait_thr.join(2)
          end
          out_reader.kill
          err_reader.kill
          return [false, '', 'timeout']
        end

        status = wait_thr.value
        stdout_str = out_reader.value
        stderr_str = err_reader.value
      end

      [status && status.success?, stdout_str, stderr_str]
    rescue => e
      [false, '', e.message]
    end
  end
end
