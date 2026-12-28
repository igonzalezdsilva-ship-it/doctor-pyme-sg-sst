# ==============================================================================
# MÓDULO BACKEND: MINERO AMBIENTAL (FBM - ANM COLOMBIA & RESPEL - IDEAM)
# Persistencia atómica en servidor (DB_FILE + UPLOADS_DIR) con aislamiento por
# tenant_id, soporte en memoria para usuario Demo y generador nativo .xlsx/.zip
# ==============================================================================

require 'json'
require 'securerandom'
require 'fileutils'
require 'base64'
require 'csv'
require 'cgi'
require 'time'

# ------------------------------------------------------------------------------
# Generador Nativo de Libros Excel (.xlsx - Office Open XML) sobre PureRubyZip
# Cero dependencias externas: compatible con Excel, Google Sheets y LibreOffice.
# ------------------------------------------------------------------------------
module PureRubyXlsx
  def self.xml_escape(str)
    str.to_s
       .gsub('&', '&amp;')
       .gsub('<', '&lt;')
       .gsub('>', '&gt;')
       .gsub('"', '&quot;')
       .gsub("'", '&apos;')
  end

  def self.col_letter(idx)
    letter = +''
    n = idx + 1
    while n > 0
      n, rem = (n - 1).divmod(26)
      letter.prepend((65 + rem).chr)
    end
    letter
  end

  def self.safe_sheet_name(name, used)
    clean = name.to_s.gsub(%r{[\[\]\*\?:/\\]}, ' ').strip
    clean = clean[0, 31] if clean.length > 31
    clean = 'Hoja' if clean.empty?
    base = clean
    i = 2
    while used.include?(clean.downcase)
      suffix = "_#{i}"
      clean = "#{base[0, 31 - suffix.length]}#{suffix}"
      i += 1
    end
    used << clean.downcase
    clean
  end

  # sheets: [{ name: 'AVANCE', rows: [[val1, val2, ...], ...], header_rows: [0] }]
  def self.build(sheets)
    files = {}
    used_names = []
    normalized = sheets.map do |sh|
      {
        name: safe_sheet_name(sh[:name], used_names),
        rows: sh[:rows] || [],
        header_rows: Array(sh[:header_rows] || [0])
      }
    end

    # [Content_Types].xml
    sheet_overrides = normalized.each_with_index.map do |_, i|
      %(<Override PartName="/xl/worksheets/sheet#{i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>)
    end.join
    files['[Content_Types].xml'] = <<~XML
      <?xml version="1.0" encoding="UTF-8" standalone="yes"?>
      <Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
        <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
        <Default Extension="xml" ContentType="application/xml"/>
        <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
        <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
        #{sheet_overrides}
      </Types>
    XML

    # _rels/.rels
    files['_rels/.rels'] = <<~XML
      <?xml version="1.0" encoding="UTF-8" standalone="yes"?>
      <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
        <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
      </Relationships>
    XML

    # xl/workbook.xml
    sheets_xml = normalized.each_with_index.map do |sh, i|
      %(<sheet name="#{xml_escape(sh[:name])}" sheetId="#{i + 1}" r:id="rId#{i + 1}"/>)
    end.join
    files['xl/workbook.xml'] = <<~XML
      <?xml version="1.0" encoding="UTF-8" standalone="yes"?>
      <workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"
                xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
        <sheets>#{sheets_xml}</sheets>
      </workbook>
    XML

    # xl/_rels/workbook.xml.rels
    rels_xml = normalized.each_with_index.map do |_, i|
      %(<Relationship Id="rId#{i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet#{i + 1}.xml"/>)
    end.join
    rels_xml += %(<Relationship Id="rId#{normalized.size + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>)
    files['xl/_rels/workbook.xml.rels'] = <<~XML
      <?xml version="1.0" encoding="UTF-8" standalone="yes"?>
      <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
        #{rels_xml}
      </Relationships>
    XML

    # xl/styles.xml (0=default, 1=header teal bold white, 2=bold total row, 3=decimal 2, 4=currency COP)
    files['xl/styles.xml'] = <<~XML
      <?xml version="1.0" encoding="UTF-8" standalone="yes"?>
      <styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
        <numFmts count="2">
          <numFmt numFmtId="164" formatCode="#,##0.00"/>
          <numFmt numFmtId="165" formatCode="$ #,##0"/>
        </numFmts>
        <fonts count="3">
          <font><sz val="10"/><name val="Calibri"/><color rgb="FF172125"/></font>
          <font><b/><sz val="10"/><name val="Calibri"/><color rgb="FFFFFFFF"/></font>
          <font><b/><sz val="10"/><name val="Calibri"/><color rgb="FF0F766E"/></font>
        </fonts>
        <fills count="4">
          <fill><patternFill patternType="none"/></fill>
          <fill><patternFill patternType="gray125"/></fill>
          <fill><patternFill patternType="solid"><fgColor rgb="FF0F766E"/></patternFill></fill>
          <fill><patternFill patternType="solid"><fgColor rgb="FFE4F3F1"/></patternFill></fill>
        </fills>
        <borders count="2">
          <border><left/><right/><top/><bottom/><diagonal/></border>
          <border>
            <left style="thin"><color rgb="FFD9DFE2"/></left>
            <right style="thin"><color rgb="FFD9DFE2"/></right>
            <top style="thin"><color rgb="FFD9DFE2"/></top>
            <bottom style="thin"><color rgb="FFD9DFE2"/></bottom>
          </border>
        </borders>
        <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
        <cellXfs count="5">
          <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1"/>
          <xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>
          <xf numFmtId="0" fontId="2" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>
          <xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1"/>
          <xf numFmtId="165" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1"/>
        </cellXfs>
      </styleSheet>
    XML

    # Worksheets
    normalized.each_with_index do |sh, s_idx|
      col_widths = {}
      rows_xml = sh[:rows].each_with_index.map do |row, r_idx|
        is_header = sh[:header_rows].include?(r_idx)
        is_total = !is_header && row[0].to_s.upcase.start_with?('TOTAL', 'SUBTOTAL')
        cells_xml = row.each_with_index.map do |val, c_idx|
          ref = "#{col_letter(c_idx)}#{r_idx + 1}"
          str_len = val.to_s.length + 3
          col_widths[c_idx] = [[col_widths[c_idx] || 10, str_len].max, 42].min

          if is_header
            %(<c r="#{ref}" s="1" t="inlineStr"><is><t>#{xml_escape(val)}</t></is></c>)
          elsif val.is_a?(Numeric)
            style = is_total ? 2 : (val.is_a?(Float) ? 3 : 0)
            %(<c r="#{ref}" s="#{style}"><v>#{val}</v></c>)
          else
            style = is_total ? 2 : 0
            %(<c r="#{ref}" s="#{style}" t="inlineStr"><is><t>#{xml_escape(val)}</t></is></c>)
          end
        end.join
        %(<row r="#{r_idx + 1}">#{cells_xml}</row>)
      end.join

      cols_xml = if col_widths.empty?
                   ''
                 else
                   inner = col_widths.keys.sort.map do |ci|
                     %(<col min="#{ci + 1}" max="#{ci + 1}" width="#{col_widths[ci]}" customWidth="1"/>)
                   end.join
                   "<cols>#{inner}</cols>"
                 end

      files["xl/worksheets/sheet#{s_idx + 1}.xml"] = <<~XML
        <?xml version="1.0" encoding="UTF-8" standalone="yes"?>
        <worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
          #{cols_xml}
          <sheetData>#{rows_xml}</sheetData>
        </worksheet>
      XML
    end

    PureRubyZip.create_zip(files)
  end
end

# ------------------------------------------------------------------------------
# API REST DEL MÓDULO MINERO AMBIENTAL
# ------------------------------------------------------------------------------
module MineroAmbientalAPI
  MONTH_NAMES = %w[Enero Febrero Marzo Abril Mayo Junio Julio Agosto Septiembre Octubre Noviembre Diciembre].freeze
  MONTH_SHORT = %w[Ene Feb Mar Abr May Jun Jul Ago Sep Oct Nov Dic].freeze

  MINING_KEYS = %w[
    mining_exploitation_monthly
    mining_annual_fbm_metadata
    mining_payroll_imports
    mining_payroll_employees_monthly
    mining_workforce_monthly_summary
    mining_employee_absences_monthly
    mining_accounting_invoices
    mining_respel_catalog
    mining_respel_records_monthly
    compensacion_especies
    compensacion_individuos
    compensacion_bitacora
  ].freeze

  DEFAULT_COMPENSACION_ESPECIES = [
    { especie_comun: 'Chilco',  especie_cientifica: 'Baccharis macrantha', prefijo_codigo: 'CHI', meta_individuos: 100 },
    { especie_comun: 'Hayuelo', especie_cientifica: 'Dodonaea viscosa',    prefijo_codigo: 'HAY', meta_individuos: 90  },
    { especie_comun: 'Chicalá', especie_cientifica: 'Tecoma stans',        prefijo_codigo: 'CHC', meta_individuos: 80  },
    { especie_comun: 'Aliso',   especie_cientifica: 'Alnus acuminata',     prefijo_codigo: 'ALI', meta_individuos: 80  },
    { especie_comun: 'Chilca',  especie_cientifica: 'Baccharis latifolia', prefijo_codigo: 'CHL', meta_individuos: 50  }
  ].freeze

  COMPENSACION_ESTADOS = %w[SANO OBSERVACION PLAGA_ENFERMEDAD MUERTO REPUESTO].freeze

  COMPENSACION_ESTADO_LABELS = {
    'SANO' => 'Sano',
    'OBSERVACION' => 'Estrés hídrico / Observación',
    'PLAGA_ENFERMEDAD' => 'Presencia de plagas/enfermedad',
    'MUERTO' => 'Muerto',
    'REPUESTO' => 'Repuesto'
  }.freeze

  DEFAULT_RESPEL_CATALOG = [
    { waste_name: 'Aceite', respel_code: 'Y8 - Aceites usados', default_unit_label: 'Galones' },
    { waste_name: 'Biológicos', respel_code: 'Y1 - Residuos biosanitarios / biológicos', default_unit_label: 'Bolsas' },
    { waste_name: 'Filtros ACPM', respel_code: 'Y9 / Y8 - Filtros contaminados con hidrocarburos', default_unit_label: 'Filtros' },
    { waste_name: 'Material con HC', respel_code: 'Y9 - Estopas, trapos y materiales contaminados con hidrocarburos', default_unit_label: 'Bolsas' },
    { waste_name: 'Tierra con HC', respel_code: 'Y9 - Suelo/tierra contaminada con hidrocarburos', default_unit_label: 'Canecas' },
    { waste_name: 'Baterías', respel_code: 'Y31 / A1160 - Baterías plomo-ácido / pilas', default_unit_label: 'Unidades' },
    { waste_name: 'Residuos de pintura', respel_code: 'Y12 - Residuos de tintas, colorantes, pigmentos, pinturas y lacas', default_unit_label: 'Canecas' },
    { waste_name: 'EPP Contaminados', respel_code: 'Y9 / A4130 - Elementos de protección personal contaminados con sustancias peligrosas', default_unit_label: 'Bolsas' },
    { waste_name: 'Sólidos', respel_code: 'Y9 / A4060 - Residuos sólidos contaminados con sustancias peligrosas', default_unit_label: 'Bolsas' },
    { waste_name: 'Envases', respel_code: 'A4130 - Envases y contenedores contaminados con residuos peligrosos', default_unit_label: 'Unidades' },
    { waste_name: 'Filtro de aire', respel_code: 'Y9 / Y8 - Filtros de aire contaminados con hidrocarburos o sustancias peligrosas', default_unit_label: 'Filtros' },
    { waste_name: 'RAEE (Aparatos Eléctricos y Electrónicos)', respel_code: 'A1180 - Residuos de aparatos eléctricos y electrónicos (RAEE)', default_unit_label: 'Unidades' }
  ].freeze

  MINERO_MUTEX = defined?(DoctorPyme::Persistence::DB_MUTEX) ? DoctorPyme::Persistence::DB_MUTEX : Mutex.new
  @@demo_store = {}
  @@demo_files = {}

  def self.now_bogota
    Time.now.getlocal('-05:00').iso8601
  end

  def self.json_res(res, status, obj)
    res.status = status
    res['Content-Type'] = 'application/json; charset=utf-8'
    res.body = obj.to_json
  end

  def self.is_demo_request?(req, tenant_id, claims)
    return true if tenant_id.to_s == 'emp-demo'
    return true if req['X-Demo-Mode'].to_s.downcase == 'true'
    return true if claims && (claims['is_demo'] == true || claims['email'].to_s.downcase == 'demo@doctorpyme.com')
    false
  end

  def self.authorize_tenant!(req, tenant_id, db)
    auth_header = req['Authorization'] || req['authorization'] || (req.query && req.query['token'])
    claims = nil
    if auth_header && !auth_header.to_s.strip.empty?
      claims = TOPLEVEL_BINDING.receiver.send(:verify_jwt_token, auth_header)
      raise SecurityError, 'Token de autenticación inválido o expirado.' unless claims
    end
    return nil if claims.nil? # Retrocompatibilidad con sesiones locales sin JWT emitido

    email = claims['email'].to_s.strip.downcase
    rol = (claims['rol'] || claims['role'] || '').to_s.upcase
    return claims if email == 'i.gonzalez.dsilva@gmail.com' && ['SUPERADMIN', 'SUPER_ADMIN'].include?(rol)
    return claims if is_demo_request?(req, tenant_id, claims)

    user_id = claims['user_id'].to_s
    memberships = db['user_tenant_memberships'] || []
    has_mem = memberships.any? do |m|
      m['user_id'] == user_id && m['tenant_id'] == tenant_id && m['activo'] != false && m['is_active'] != false
    end
    has_mem ||= (claims['tenant_id'].to_s == tenant_id)
    unless has_mem
      raise SecurityError, "Acceso Denegado: Aislamiento de Seguridad Empresarial para tenant #{tenant_id}"
    end
    claims
  end

  def self.ensure_mining_collections(db)
    MINING_KEYS.each { |k| db[k] ||= [] }
    db
  end

  def self.seed_respel_for_tenant!(db, tenant_id)
    ensure_mining_collections(db)
    changed = false
    existing = db['mining_respel_catalog'].select { |c| c['tenant_id'] == tenant_id }
    DEFAULT_RESPEL_CATALOG.each_with_index do |item, idx|
      already = existing.any? { |c| c['waste_name'].to_s.strip.downcase == item[:waste_name].downcase }
      next if already
      db['mining_respel_catalog'] << {
        'id' => "respel-sys-#{tenant_id.gsub(/[^a-zA-Z0-9]/, '')}-#{idx + 1}",
        'tenant_id' => tenant_id,
        'waste_name' => item[:waste_name],
        'respel_code' => item[:respel_code],
        'default_unit_label' => item[:default_unit_label],
        'is_system_default' => true,
        'is_active' => true,
        'created_at' => now_bogota
      }
      changed = true
    end
    changed
  end

  def self.normalize_compensacion_estado(val)
    s = val.to_s.strip.upcase.tr('ÁÉÍÓÚ ', 'AEIOU_')
    return 'REPUESTO' if s.include?('REPUEST') || s.include?('REEMPLAZ')
    return 'MUERTO' if s.include?('MUERT') || s.include?('SEC') || s.include?('PERDID')
    return 'PLAGA_ENFERMEDAD' if s.include?('PLAGA') || s.include?('ENFERM') || s.include?('CRITIC') || s.include?('HONGO')
    return 'OBSERVACION' if s.include?('OBSERV') || s.include?('ESTRES') || s.include?('HIDRIC') || s.include?('REGULAR') || s.include?('ALERTA')
    'SANO'
  end

  def self.seed_compensacion_for_tenant!(db, tenant_id)
    ensure_mining_collections(db)
    changed = false
    existing = db['compensacion_especies'].select { |c| c['tenant_id'] == tenant_id }
    DEFAULT_COMPENSACION_ESPECIES.each_with_index do |item, idx|
      already = existing.any? { |c| c['especie_comun'].to_s.strip.downcase == item[:especie_comun].downcase }
      next if already
      db['compensacion_especies'] << {
        'id' => "cesp-sys-#{tenant_id.gsub(/[^a-zA-Z0-9]/, '')}-#{idx + 1}",
        'tenant_id' => tenant_id,
        'especie_comun' => item[:especie_comun],
        'especie_cientifica' => item[:especie_cientifica],
        'prefijo_codigo' => item[:prefijo_codigo],
        'meta_individuos' => item[:meta_individuos],
        'es_base_plan' => true,
        'activo' => true,
        'created_at' => now_bogota
      }
      changed = true
    end
    changed
  end

  def self.next_code_for_prefix(individuos, prefix)
    pfx = prefix.to_s.gsub(/[^a-zA-Z0-9]/, '').upcase
    pfx = 'ARB' if pfx.empty?
    max_num = 0
    rx = /\A#{Regexp.escape(pfx)}-(\d+)\z/i
    individuos.each do |ind|
      m = ind['codificacion'].to_s.strip.match(rx)
      next unless m
      n = m[1].to_i
      max_num = n if n > max_num
    end
    format('%s-%03d', pfx, max_num + 1)
  end

  def self.build_compensacion_dashboard(db, tenant_id, include_bitacora: false)
    especies = db['compensacion_especies'].select { |e| e['tenant_id'] == tenant_id && e['activo'] != false }
    individuos = db['compensacion_individuos'].select { |i| i['tenant_id'] == tenant_id }
    bitacora = db['compensacion_bitacora'].select { |b| b['tenant_id'] == tenant_id }

    bit_by_ind = Hash.new { |h, k| h[k] = [] }
    bitacora.each { |b| bit_by_ind[b['individuo_id']] << b }
    bit_by_ind.each_value do |list|
      list.sort_by! { |b| [b['fecha_actividad'].to_s, b['created_at'].to_s] }
      list.reverse!
    end

    enriched_ind = individuos.map do |ind|
      entries = bit_by_ind[ind['id']] || []
      latest = entries.first
      photo_count = entries.sum { |e| Array(e['fotos_urls']).size } + (ind['foto_principal_url'].to_s.empty? ? 0 : 1)
      ind.merge(
        'ultimo_mantenimiento' => latest ? latest['fecha_actividad'] : nil,
        'ultimo_responsable' => latest ? latest['responsable'] : nil,
        'ultimo_resumen_labores' => latest ? [
          latest['fertilizacion_aplicada'] ? 'Fertilización' : nil,
          latest['control_maleza'] ? 'Plateo/Maleza' : nil,
          latest['podas'] ? 'Podas' : nil,
          latest['riegos'] ? 'Riego' : nil,
          latest['es_reposicion'] ? 'Reposición' : nil
        ].compact : [],
        'total_registros' => entries.size,
        'total_fotos' => photo_count
      )
    end.sort_by do |i|
      raw = i['codificacion'].to_s.strip.upcase
      prefix = raw[/\A[A-ZÁÉÍÓÚÑ]+/] || ''
      num_match = raw[/\d+/]
      num = num_match ? num_match.to_i : 999_999_999
      [prefix, num, raw]
    end

    total_sembrados = enriched_ind.size
    meta_total = especies.sum { |e| e['meta_individuos'].to_i }
    meta_total = 400 if meta_total <= 0

    vivos = enriched_ind.count { |i| i['estado_fitosanitario'] != 'MUERTO' }
    sanos = enriched_ind.count { |i| i['estado_fitosanitario'] == 'SANO' }
    en_observacion = enriched_ind.count { |i| i['estado_fitosanitario'] == 'OBSERVACION' }
    con_plaga = enriched_ind.count { |i| i['estado_fitosanitario'] == 'PLAGA_ENFERMEDAD' }
    alerta_enfermos = en_observacion + con_plaga
    muertos = enriched_ind.count { |i| i['estado_fitosanitario'] == 'MUERTO' }
    repuestos = enriched_ind.count { |i| i['estado_fitosanitario'] == 'REPUESTO' || i['estado_reposicion'] == true }
    mortalidad_total = enriched_ind.count { |i| i['estado_fitosanitario'] == 'MUERTO' || i['estado_fitosanitario'] == 'REPUESTO' || i['estado_reposicion'] == true }
    supervivencia_pct = total_sembrados > 0 ? ((vivos.to_f / total_sembrados) * 100.0).round(1) : nil
    cumple_car_90 = supervivencia_pct.nil? ? nil : (supervivencia_pct >= 90.0)

    especies_resumen = especies.map do |esp|
      sp_inds = enriched_ind.select { |i| i['especie_comun'].to_s.strip.downcase == esp['especie_comun'].to_s.strip.downcase }
      sp_sem = sp_inds.size
      sp_vivos = sp_inds.count { |i| i['estado_fitosanitario'] != 'MUERTO' }
      sp_alerta = sp_inds.count { |i| %w[OBSERVACION PLAGA_ENFERMEDAD].include?(i['estado_fitosanitario']) }
      sp_muertos = sp_inds.count { |i| i['estado_fitosanitario'] == 'MUERTO' }
      sp_rep = sp_inds.count { |i| i['estado_fitosanitario'] == 'REPUESTO' || i['estado_reposicion'] == true }
      meta = esp['meta_individuos'].to_i
      cumpl = meta > 0 ? ((sp_sem.to_f / meta) * 100.0).round(1) : (sp_sem > 0 ? 100.0 : 0.0)
      sup = sp_sem > 0 ? ((sp_vivos.to_f / sp_sem) * 100.0).round(1) : nil
      esp.merge(
        'sembrados' => sp_sem,
        'vivos' => sp_vivos,
        'alerta' => sp_alerta,
        'muertos' => sp_muertos,
        'repuestos' => sp_rep,
        'cumplimiento_pct' => cumpl,
        'supervivencia_pct' => sup,
        'siguiente_codigo' => next_code_for_prefix(enriched_ind, esp['prefijo_codigo'])
      )
    end

    # Incluir especies extra si existen individuos cargados cuya especie no estaba en catálogo
    known_names = especies_resumen.map { |e| e['especie_comun'].to_s.strip.downcase }
    extra_groups = enriched_ind.reject { |i| known_names.include?(i['especie_comun'].to_s.strip.downcase) }
                               .group_by { |i| i['especie_comun'].to_s.strip }
    extra_groups.each do |name, sp_inds|
      next if name.empty?
      sp_sem = sp_inds.size
      sp_vivos = sp_inds.count { |i| i['estado_fitosanitario'] != 'MUERTO' }
      especies_resumen << {
        'id' => "cesp-extra-#{name.downcase.gsub(/[^a-z0-9]/, '')}",
        'tenant_id' => tenant_id,
        'especie_comun' => name,
        'especie_cientifica' => sp_inds.first['especie_cientifica'].to_s,
        'prefijo_codigo' => name.gsub(/[^a-zA-Z]/, '')[0, 3].to_s.upcase,
        'meta_individuos' => 0,
        'es_base_plan' => false,
        'sembrados' => sp_sem,
        'vivos' => sp_vivos,
        'alerta' => sp_inds.count { |i| %w[OBSERVACION PLAGA_ENFERMEDAD].include?(i['estado_fitosanitario']) },
        'muertos' => sp_inds.count { |i| i['estado_fitosanitario'] == 'MUERTO' },
        'repuestos' => sp_inds.count { |i| i['estado_fitosanitario'] == 'REPUESTO' || i['estado_reposicion'] == true },
        'cumplimiento_pct' => 100.0,
        'supervivencia_pct' => ((sp_vivos.to_f / sp_sem) * 100.0).round(1),
        'siguiente_codigo' => next_code_for_prefix(enriched_ind, name.gsub(/[^a-zA-Z]/, '')[0, 3].to_s.upcase)
      }
    end

    empresa = (db['empresas'] || []).find { |e| e['id'] == tenant_id } || {}

    result = {
      ok: true,
      tenant_id: tenant_id,
      company_name: empresa['razonSocial'] || empresa['razon_social'] || tenant_id,
      company_nit: empresa['nit'] || '',
      plan_info: {
        documento: 'Plan de Compensación Ambiental 2026 (DOC-AMB-001)',
        acto_administrativo: 'AUTO DRBC No. 01216000434 (CAR)',
        predio: 'Predio Los Ochoa Mochuelo II',
        area_m2: 2165,
        vigencia: '2026–2031',
        supervivencia_minima_car: 90
      },
      kpis: {
        total_sembrados: total_sembrados,
        meta_total: meta_total,
        avance_siembra_pct: meta_total > 0 ? ((total_sembrados.to_f / meta_total) * 100.0).round(1) : 0.0,
        vivos: vivos,
        sanos: sanos,
        en_observacion: en_observacion,
        con_plaga: con_plaga,
        alerta_enfermos: alerta_enfermos,
        muertos: muertos,
        repuestos: repuestos,
        mortalidad_total: mortalidad_total,
        supervivencia_pct: supervivencia_pct,
        cumple_car_90: cumple_car_90,
        total_bitacoras: bitacora.size
      },
      especies: especies_resumen,
      individuos: enriched_ind
    }
    result[:bitacora_por_individuo] = bit_by_ind if include_bitacora
    result
  end

  def self.build_compensacion_excel(db, tenant_id)
    dash = build_compensacion_dashboard(db, tenant_id, include_bitacora: true)
    k = dash[:kpis]
    pinfo = dash[:plan_info]

    # Hoja 1: RESUMEN_ESPECIES_CAR
    sh_resumen = [
      ['PLAN DE COMPENSACIÓN AMBIENTAL — REPORTE CAR', pinfo[:documento], pinfo[:acto_administrativo], pinfo[:predio], "#{pinfo[:area_m2]} m²", "Vigencia #{pinfo[:vigencia]}"],
      ['Empresa', dash[:company_name], 'NIT', dash[:company_nit], 'Fecha Exportación', Time.now.getlocal('-05:00').strftime('%Y-%m-%d %H:%M')],
      ['KPIs Generales', "Sembrados: #{k[:total_sembrados]} / #{k[:meta_total]}", "Vivos: #{k[:vivos]}", "Supervivencia: #{k[:supervivencia_pct].nil? ? 'N/A' : "#{k[:supervivencia_pct]}%"}", "En Alerta: #{k[:alerta_enfermos]}", "Muertos: #{k[:muertos]} · Repuestos: #{k[:repuestos]}"],
      [],
      ['Especie (Nombre Común)', 'Nombre Científico', 'Prefijo', 'Meta CAR', 'Sembrados', 'Vivos', 'En Alerta / Plaga', 'Muertos', 'Repuestos', '% Cumplimiento Meta', '% Supervivencia'],
      *dash[:especies].map do |e|
        [
          e['especie_comun'],
          e['especie_cientifica'],
          e['prefijo_codigo'],
          e['meta_individuos'].to_i,
          e['sembrados'].to_i,
          e['vivos'].to_i,
          e['alerta'].to_i,
          e['muertos'].to_i,
          e['repuestos'].to_i,
          e['cumplimiento_pct'].to_f,
          e['supervivencia_pct'].nil? ? 'N/A' : e['supervivencia_pct'].to_f
        ]
      end,
      [
        'TOTAL PLAN COMPENSACIÓN', '', '',
        k[:meta_total], k[:total_sembrados], k[:vivos], k[:alerta_enfermos], k[:muertos], k[:repuestos],
        k[:avance_siembra_pct], k[:supervivencia_pct].nil? ? 'N/A' : k[:supervivencia_pct]
      ]
    ]

    # Hoja 2: INVENTARIO_INDIVIDUOS
    sh_inv = [
      ['Codificación', 'Especie Común', 'Nombre Científico', 'Fecha de Siembra', 'Estado Fitosanitario', 'Altura Inicial (cm)', 'Altura Actual (cm)', 'Crecimiento (cm)', 'Repuesto', 'Rumbo', 'Latitud', 'Longitud', 'Precisión GPS (m)', 'Altitud (m)', 'Último Mantenimiento', 'Responsable Últ. Visita', 'Registros Bitácora', 'N° Fotos', 'Observaciones'],
      *dash[:individuos].map do |i|
        h_ini = i['altura_inicial'].to_f.round(1)
        h_act = i['altura_actual'].to_f.round(1)
        rumbo_str = [i['rumbo_grados'].to_s.strip, i['rumbo_direccion'].to_s.strip].reject(&:empty?).join(' ')
        lat_str = [i['latitud'].to_s.strip, (i['latitud'].to_s.strip.empty? ? '' : i['latitud_direccion'].to_s.strip)].reject(&:empty?).join(' ')
        lon_str = [i['longitud'].to_s.strip, (i['longitud'].to_s.strip.empty? ? '' : i['longitud_direccion'].to_s.strip)].reject(&:empty?).join(' ')
        [
          i['codificacion'],
          i['especie_comun'],
          i['especie_cientifica'],
          i['fecha_siembra'],
          COMPENSACION_ESTADO_LABELS[i['estado_fitosanitario']] || i['estado_fitosanitario'],
          h_ini,
          h_act,
          (h_act - h_ini).round(1),
          (i['estado_reposicion'] || i['estado_fitosanitario'] == 'REPUESTO') ? 'Sí' : 'No',
          rumbo_str,
          lat_str,
          lon_str,
          i['gps_precision_m'].nil? ? '' : i['gps_precision_m'].to_f.round(1),
          i['gps_altitud_m'].nil? ? '' : i['gps_altitud_m'].to_f.round(1),
          i['ultimo_mantenimiento'].to_s,
          i['ultimo_responsable'].to_s,
          i['total_registros'].to_i,
          i['total_fotos'].to_i,
          i['observaciones'].to_s
        ]
      end
    ]

    # Hoja 3: BITACORA_MANTENIMIENTO
    ind_map = dash[:individuos].each_with_object({}) { |i, h| h[i['id']] = i }
    all_bits = dash[:bitacora_por_individuo].values.flatten.sort_by { |b| [b['fecha_actividad'].to_s, b['created_at'].to_s] }.reverse
    sh_bit = [
      ['Codificación', 'Especie', 'Fecha Actividad', 'Responsable', 'Estado Evaluado', 'Fertilización', 'Detalle Fertilización', 'Control Maleza', 'Tipo / Detalle Maleza', 'Podas', 'Tipo / Detalle Podas', 'Riegos', 'Detalle Riegos', 'Altura (cm)', 'Reposición', 'N° Fotos', 'Observaciones'],
      *all_bits.map do |b|
        ind = ind_map[b['individuo_id']] || {}
        maleza_info = [b['control_maleza_tipo'], b['control_maleza_detalle']].reject { |x| x.to_s.strip.empty? }.join(' - ')
        podas_info = [b['podas_tipo'], b['podas_detalle']].reject { |x| x.to_s.strip.empty? }.join(' - ')
        [
          ind['codificacion'].to_s,
          ind['especie_comun'].to_s,
          b['fecha_actividad'].to_s,
          b['responsable'].to_s,
          COMPENSACION_ESTADO_LABELS[b['estado_fitosanitario']] || b['estado_fitosanitario'].to_s,
          b['fertilizacion_aplicada'] ? 'Sí' : 'No',
          b['fertilizacion_detalle'].to_s,
          b['control_maleza'] ? 'Sí' : 'No',
          maleza_info,
          b['podas'] ? 'Sí' : 'No',
          podas_info,
          b['riegos'] ? 'Sí' : 'No',
          b['riegos_detalle'].to_s,
          b['altura_registrada'].nil? ? '' : b['altura_registrada'].to_f.round(1),
          b['es_reposicion'] ? 'Sí' : 'No',
          Array(b['fotos_urls']).size,
          b['observaciones'].to_s
        ]
      end
    ]

    PureRubyXlsx.build([
      { name: 'RESUMEN_ESPECIES_CAR', rows: sh_resumen, header_rows: [0, 4] },
      { name: 'INVENTARIO_INDIVIDUOS', rows: sh_inv, header_rows: [0] },
      { name: 'BITACORA_MANTENIMIENTO', rows: sh_bit, header_rows: [0] }
    ])
  end

  def self.load_db(is_demo, tenant_id)
    if is_demo
      @@demo_store[tenant_id] ||= begin
        base = { 'empresas' => [{ 'id' => tenant_id, 'razonSocial' => 'Empresa Demo Minera S.A.S.', 'nit' => '900000000-1', 'has_mining_license' => true }] }
        ensure_mining_collections(base)
        seed_respel_for_tenant!(base, tenant_id)
        seed_compensacion_for_tenant!(base, tenant_id)
        base
      end
      return @@demo_store[tenant_id]
    end
    db = File.exist?(DB_FILE) ? JSON.parse(File.read(DB_FILE)) : {}
    ensure_mining_collections(db)
    db
  end

  def self.with_db_write(is_demo, tenant_id)
    if is_demo
      db = load_db(true, tenant_id)
      result = yield(db)
      return result
    end

    MINERO_MUTEX.synchronize do
      db = File.exist?(DB_FILE) ? JSON.parse(File.read(DB_FILE)) : {}
      ensure_mining_collections(db)
      result = yield(db)
      db['updatedAt'] = now_bogota
      if defined?(DoctorPyme::Persistence)
        DoctorPyme::Persistence.write_db_atomic!(DB_FILE, db, already_locked: true)
      else
        tmp_file = "#{DB_FILE}.tmp.#{Process.pid}.#{Thread.current.object_id}"
        File.open(tmp_file, 'w:UTF-8') { |f| f.write(JSON.pretty_generate(db)); f.flush; f.fsync }
        File.rename(tmp_file, DB_FILE)
      end
      result
    end
  end

  def self.save_uploaded_file(is_demo, tenant_id, year, month, subdir, file_name, base64_or_raw, is_base64 = true, replace_ref: nil)
    safe_tenant = tenant_id.to_s.gsub(/[^a-zA-Z0-9_-]/, '')
    safe_subdir = subdir.to_s.gsub(/[^a-zA-Z0-9_-]/, '').downcase
    clean_name = File.basename(file_name.to_s).gsub(/[^a-zA-Z0-9._-]/, '_')
    clean_name = "archivo_#{Time.now.to_i}.bin" if clean_name.empty?
    ts = Time.now.strftime('%Y%m%d_%H%M%S')
    rel_key = "tenants/#{safe_tenant}/minero-ambiental/#{year}/#{format('%02d', month.to_i)}/#{safe_subdir}/#{ts}_#{clean_name}"

    bytes = if is_base64
              raw_b64 = base64_or_raw.to_s.include?(',') ? base64_or_raw.to_s.split(',', 2)[1] : base64_or_raw.to_s
              Base64.decode64(raw_b64.to_s)
            else
              base64_or_raw.to_s
            end

    if is_demo
      # Validar seguridad igualmente en demo
      DoctorPyme::MediaOptimizer.inspect_and_validate!(bytes, filename: clean_name) if defined?(DoctorPyme::MediaOptimizer)
      @@demo_files[rel_key] = bytes
      return rel_key
    end

    if defined?(STORAGE_ENGINE)
      cat = safe_subdir.include?('compensacion') ? 'photo' : 'evidence'
      rec = STORAGE_ENGINE.store_file!(
        company_id: tenant_id,
        bytes: bytes,
        filename: clean_name,
        category: cat,
        module_name: "minero_#{safe_subdir}",
        replace_file_id: replace_ref
      )
      return rec['url']
    end

    full_path = File.join(UPLOADS_DIR, rel_key)
    FileUtils.mkdir_p(File.dirname(full_path))
    File.binwrite(full_path, bytes)
    rel_key
  end

  def self.read_uploaded_file(is_demo, rel_key, tenant_id: nil)
    return nil if rel_key.to_s.empty? || rel_key.to_s.include?('..')
    return @@demo_files[rel_key] if is_demo
    if defined?(STORAGE_ENGINE) && (rel_key.to_s.include?('/api/files/fil_') || rel_key.to_s.start_with?('fil_'))
      fetched = STORAGE_ENGINE.fetch_file_for_tenant(rel_key, requested_company_id: tenant_id)
      return nil unless fetched && fetched[:ok]
      return STORAGE_ENGINE.read_decompressed_bytes(fetched[:abs_path], fetched[:gzipped])
    end
    full_path = File.expand_path(File.join(UPLOADS_DIR, rel_key))
    uploads_root = File.expand_path(UPLOADS_DIR)
    return nil unless full_path.start_with?(uploads_root + '/')
    File.exist?(full_path) ? File.binread(full_path) : nil
  end

  def self.release_uploaded_file(is_demo, rel_key, tenant_id)
    return if is_demo || rel_key.to_s.strip.empty?
    if defined?(STORAGE_ENGINE)
      if rel_key.to_s.include?('/api/files/fil_') || rel_key.to_s.start_with?('fil_')
        STORAGE_ENGINE.release_file!(rel_key, company_id: tenant_id)
        return
      end
    end
    # Archivo legacy en uploads/
    full_path = File.expand_path(File.join(UPLOADS_DIR, rel_key.to_s))
    uploads_root = File.expand_path(UPLOADS_DIR)
    if full_path.start_with?(uploads_root + '/') && File.file?(full_path)
      File.delete(full_path) rescue nil
    end
  end

  def self.normalize_area(val)
    s = val.to_s.strip.upcase.tr('ÁÉÍÓÚ', 'AEIOU')
    return 'EXPLOTACION' if s.include?('EXPLOT') || s.include?('MINA') || s.include?('CANTERA')
    return 'MANTENIMIENTO' if s.include?('MANTEN')
    return 'ADMINISTRACION' if s.include?('ADMIN') || s.include?('OFICINA') || s.include?('GERENC')
    'OPERACION'
  end

  def self.normalize_gender(val)
    s = val.to_s.strip.upcase
    return 'MUJER' if s.start_with?('M', 'F') && s != 'MASCULINO'
    'HOMBRE'
  end

  def self.normalize_contract(val)
    s = val.to_s.strip.upcase.tr('ÁÉÍÓÚ ', 'AEIOU_')
    return 'TEMPORAL' if s.include?('TEMP')
    return 'CONTRATISTA_EXTERNO' if s.include?('CONTRAT')
    return 'SENA_LECTIVA' if s.include?('LECTIV')
    return 'SENA_PRODUCTIVA' if s.include?('PRODUCTIV') || s.include?('SENA')
    'PERMANENTE'
  end

  def self.normalize_role_group(val)
    s = val.to_s.strip.upcase
    return 'DIRECTIVO_ADMINISTRATIVO' if s.include?('DIRECT') || s.include?('ADMIN') || s.include?('PROF')
    'OPERARIO_OBRERO'
  end

  def self.normalize_origin(val)
    s = val.to_s.strip.upcase.tr('ÁÉÍÓÚ ', 'AEIOU_')
    return 'BOGOTA_DC' if s.include?('BOGOTA')
    return 'OTROS_MUN_CUNDINAMARCA' if s.include?('CUNDINAMARCA')
    return 'EXTRANJERO' if s.include?('EXTRANJ')
    return 'OTROS_DEPARTAMENTOS' unless s.empty?
    nil
  end

  def self.build_overview(db, tenant_id, year)
    yr = year.to_i
    exp_rows = db['mining_exploitation_monthly'].select { |r| r['tenant_id'] == tenant_id && r['period_year'].to_i == yr }
    emp_rows = db['mining_payroll_employees_monthly'].select { |r| r['tenant_id'] == tenant_id && r['period_year'].to_i == yr }
    sum_rows = db['mining_workforce_monthly_summary'].select { |r| r['tenant_id'] == tenant_id && r['period_year'].to_i == yr }
    inv_rows = db['mining_accounting_invoices'].select { |r| r['tenant_id'] == tenant_id && r['period_year'].to_i == yr }
    res_rows = db['mining_respel_records_monthly'].select { |r| r['tenant_id'] == tenant_id && r['period_year'].to_i == yr }
    meta = db['mining_annual_fbm_metadata'].find { |r| r['tenant_id'] == tenant_id && r['period_year'].to_i == yr }

    months = (1..12).map do |m|
      has_exp = exp_rows.any? { |r| r['period_month'].to_i == m && (r['total_raw_clay_tons'].to_f > 0 || r['sterile_volume_m3'].to_f > 0) }
      has_emp = emp_rows.any? { |r| r['period_month'].to_i == m }
      has_sum = sum_rows.any? { |r| r['period_month'].to_i == m && r['worked_days_month'].to_i > 0 }
      has_inv = inv_rows.any? { |r| r['period_month'].to_i == m }
      has_res = res_rows.any? { |r| r['period_month'].to_i == m }

      personal_status = if has_emp && has_sum
                          'complete'
                        elsif has_emp || has_sum
                          'in_progress'
                        else
                          'empty'
                        end
      exp_status = has_exp ? 'complete' : 'empty'
      contable_status = has_inv ? 'complete' : 'empty'
      respel_status = has_res ? 'complete' : 'empty'

      done_count = [exp_status == 'complete', personal_status == 'complete', contable_status == 'complete', respel_status == 'complete'].count(true)
      any_data = has_exp || has_emp || has_sum || has_inv || has_res
      overall = if done_count == 4
                  'complete'
                elsif any_data
                  'in_progress'
                else
                  'empty'
                end

      {
        month: m,
        label: MONTH_SHORT[m - 1],
        full_name: MONTH_NAMES[m - 1],
        overall: overall,
        explotacion: exp_status,
        personal: personal_status,
        contable: contable_status,
        respel: respel_status
      }
    end

    # Avance ponderado (48 bloques mensuales + 1 cierre anual = 49 hitos)
    completed_blocks = months.sum do |ms|
      %i[explotacion personal contable respel].count { |k| ms[k] == 'complete' }
    end
    meta_done = meta ? 1 : 0
    progress_pct = (((completed_blocks + meta_done).to_f / 49.0) * 100.0).round(1)

    empresa = (db['empresas'] || []).find { |e| e['id'] == tenant_id } || {}

    {
      ok: true,
      tenant_id: tenant_id,
      year: yr,
      company_name: empresa['razonSocial'] || empresa['razon_social'] || tenant_id,
      company_nit: empresa['nit'] || '',
      has_mining_license: empresa['has_mining_license'] == true,
      progress_pct: progress_pct,
      completed_blocks: completed_blocks + meta_done,
      total_blocks: 49,
      months: months,
      annual_metadata: meta,
      respel_catalog: db['mining_respel_catalog'].select { |c| c['tenant_id'] == tenant_id && c['is_active'] != false }
    }
  end

  def self.build_respel_response(db, tenant_id, year, filter_month = nil)
    yr = year.to_i
    catalog = db['mining_respel_catalog'].select { |c| c['tenant_id'] == tenant_id && c['is_active'] != false }
    cat_map = catalog.each_with_object({}) { |c, h| h[c['id']] = c }

    year_records = db['mining_respel_records_monthly']
      .select { |r| r['tenant_id'] == tenant_id && r['period_year'].to_i == yr }
      .sort_by { |r| [r['storage_date'].to_s, r['created_at'].to_s] }
      .reverse
      .map do |r|
        cat = cat_map[r['waste_catalog_id']] || {}
        r.merge(
          'waste_name' => cat['waste_name'] || r['waste_name'] || 'Residuo',
          'respel_code' => cat['respel_code'] || ''
        )
      end

    month_records = filter_month ? year_records.select { |r| r['period_month'].to_i == filter_month.to_i } : year_records

    # Matriz anual 12 meses por cada residuo del catálogo
    matrix = catalog.map do |c|
      cid = c['id']
      monthly = (1..12).map do |m|
        recs = year_records.select { |r| r['waste_catalog_id'] == cid && r['period_month'].to_i == m }
        {
          month: m,
          weight_kg: recs.sum { |r| r['weight_kg'].to_f }.round(2),
          volume_m3: recs.sum { |r| r['volume_m3'].to_f }.round(3),
          quantity_generated: recs.sum { |r| r['quantity_generated'].to_f }.round(2)
        }
      end
      tot_w = monthly.sum { |x| x[:weight_kg] }.round(2)
      tot_v = monthly.sum { |x| x[:volume_m3] }.round(3)
      tot_q = monthly.sum { |x| x[:quantity_generated] }.round(2)
      active_months = [monthly.count { |x| x[:weight_kg] > 0 }, 1].max
      {
        waste_catalog_id: cid,
        waste_name: c['waste_name'],
        respel_code: c['respel_code'],
        default_unit_label: c['default_unit_label'],
        is_system_default: c['is_system_default'] == true,
        months: monthly,
        total_weight_kg: tot_w,
        total_volume_m3: tot_v,
        total_quantity: tot_q,
        avg_monthly_kg: (tot_w / 12.0).round(2),
        avg_active_months_kg: (tot_w / active_months.to_f).round(2)
      }
    end

    annual_weight = year_records.sum { |r| r['weight_kg'].to_f }.round(2)
    annual_volume = year_records.sum { |r| r['volume_m3'].to_f }.round(3)
    annual_qty = year_records.sum { |r| r['quantity_generated'].to_f }.round(2)
    active_m_count = [year_records.map { |r| r['period_month'].to_i }.uniq.size, 1].max
    avg_kg_month = (annual_weight / active_m_count.to_f).round(2)

    ideam_category = if avg_kg_month < 10.0
                       { code: 'MICRO', label: 'Micro generador (< 10 kg/mes)', tone: 'ok' }
                     elsif avg_kg_month < 100.0
                       { code: 'PEQUENO', label: 'Pequeño generador (10 – 100 kg/mes)', tone: 'ok' }
                     elsif avg_kg_month < 1000.0
                       { code: 'MEDIANO', label: 'Mediano generador (100 – 1.000 kg/mes)', tone: 'warn' }
                     else
                       { code: 'GRANDE', label: 'Gran generador (> 1.000 kg/mes)', tone: 'danger' }
                     end

    month_weight = month_records.sum { |r| r['weight_kg'].to_f }.round(2)
    month_volume = month_records.sum { |r| r['volume_m3'].to_f }.round(3)
    month_qty = month_records.sum { |r| r['quantity_generated'].to_f }.round(2)
    month_types = month_records.map { |r| r['waste_catalog_id'] }.uniq.size

    {
      ok: true,
      year: yr,
      month: filter_month ? filter_month.to_i : nil,
      catalog: catalog,
      records: month_records,
      year_records_count: year_records.size,
      kpis: {
        month_weight_kg: month_weight,
        month_volume_m3: month_volume,
        month_quantity: month_qty,
        month_types_count: month_types,
        annual_weight_kg: annual_weight,
        annual_volume_m3: annual_volume,
        annual_quantity: annual_qty,
        avg_monthly_kg: avg_kg_month,
        ideam_category: ideam_category
      },
      matrix: matrix
    }
  end

  def self.build_fbm_excel(db, tenant_id, year)
    yr = year.to_i
    empresa = (db['empresas'] || []).find { |e| e['id'] == tenant_id } || {}
    emp_name = empresa['razonSocial'] || empresa['razon_social'] || tenant_id
    overview = build_overview(db, tenant_id, yr)

    exp_rows = db['mining_exploitation_monthly'].select { |r| r['tenant_id'] == tenant_id && r['period_year'].to_i == yr }
    meta = db['mining_annual_fbm_metadata'].find { |r| r['tenant_id'] == tenant_id && r['period_year'].to_i == yr } || {}
    emp_rows = db['mining_payroll_employees_monthly'].select { |r| r['tenant_id'] == tenant_id && r['period_year'].to_i == yr }
    sum_rows = db['mining_workforce_monthly_summary'].select { |r| r['tenant_id'] == tenant_id && r['period_year'].to_i == yr }
    abs_rows = db['mining_employee_absences_monthly'].select { |r| r['tenant_id'] == tenant_id && r['period_year'].to_i == yr }
    inv_rows = db['mining_accounting_invoices'].select { |r| r['tenant_id'] == tenant_id && r['period_year'].to_i == yr }
    respel = build_respel_response(db, tenant_id, yr, nil)

    # 1. AVANCE
    sh_avance = [
      ['Mes', 'Explotación', 'Personal', 'Contable', 'RESPEL', 'Estado Mensual'],
      *overview[:months].map { |m| [m[:full_name], m[:explotacion], m[:personal], m[:contable], m[:respel], m[:overall]] },
      ['TOTAL AVANCE ANUAL (%)', overview[:progress_pct], "#{overview[:completed_blocks]}/#{overview[:total_blocks]}", emp_name, empresa['nit'].to_s, yr]
    ]

    # 2. B.3. CONSTRUCCION Y MONTAJE
    const_inv = inv_rows.select { |i| i['concept_category'] == 'CONSTRUCCION_MANTENIMIENTO' }
    sh_b3 = [
      ['Fecha', 'Mes', 'Concepto / Obra', 'Área de Intervención (Lugar)', 'Área (m²)', 'Inversión ($ COP)', 'Meta Cumplida (1-10)', 'Factura'],
      *const_inv.map { |i| [i['reception_or_purchase_date'], MONTH_NAMES[i['period_month'].to_i - 1], i['item_detail_concept'], i['intervention_location'].to_s, i['intervention_area_m2'].to_f, i['total_value'].to_f, meta['construction_goal_score_1_10'] || '', i['invoice_file_name']] },
      ['TOTAL CONSTRUCCIÓN Y MONTAJE', '', '', '', const_inv.sum { |i| i['intervention_area_m2'].to_f }.round(2), const_inv.sum { |i| i['total_value'].to_f }.round(2), meta['construction_goal_score_1_10'] || '', '']
    ]

    # 3. B.6. VOLUMEN ESTERIL
    sh_b6 = [
      ['Mes', 'Volumen Estéril Removido (m³)', 'Observaciones'],
      *(1..12).map do |m|
        r = exp_rows.find { |x| x['period_month'].to_i == m } || {}
        [MONTH_NAMES[m - 1], r['sterile_volume_m3'].to_f.round(2), r['observations'].to_s]
      end,
      ['TOTAL ANUAL ESTÉRIL (m³)', exp_rows.sum { |r| r['sterile_volume_m3'].to_f }.round(2), '']
    ]

    # 4. C.1. PRODUCCION
    sh_c1 = [
      ['Mes', 'Arcilla Cruda Vendida (Ton)', 'Arcilla Proceso Productivo (Ton)', 'Total Arcilla Cruda (Ton)', 'Beneficio (Ton)', 'Transformación (Ton)'],
      *(1..12).map do |m|
        r = exp_rows.find { |x| x['period_month'].to_i == m } || {}
        [MONTH_NAMES[m - 1], r['raw_clay_sold_tons'].to_f.round(2), r['raw_clay_production_tons'].to_f.round(2), r['total_raw_clay_tons'].to_f.round(2), r['benefit_production_tons'].to_f.round(2), r['transformation_production_tons'].to_f.round(2)]
      end,
      [
        'TOTAL PRODUCCIÓN ANUAL (Ton)',
        exp_rows.sum { |r| r['raw_clay_sold_tons'].to_f }.round(2),
        exp_rows.sum { |r| r['raw_clay_production_tons'].to_f }.round(2),
        exp_rows.sum { |r| r['total_raw_clay_tons'].to_f }.round(2),
        exp_rows.sum { |r| r['benefit_production_tons'].to_f }.round(2),
        exp_rows.sum { |r| r['transformation_production_tons'].to_f }.round(2)
      ],
      ['Cierre Anual - Acopio Inicial Arcilla (Ton)', meta['initial_clay_stockpile_tons'].to_f, 'Acopio Final Arcilla (Ton)', meta['final_clay_stockpile_tons'].to_f, 'Capacidad Máx Mensual (Ton)', meta['max_monthly_plant_capacity_tons'].to_f],
      ['Compradores de Arcilla', meta['clay_buyer_companies'].to_s, 'Precio Promedio Venta ($/Ton)', meta['avg_unit_sale_price'].to_f, '', '']
    ]

    # 5. D. PROGRAMACION TRABAJO
    sh_d = [
      ['Mes', 'Días Laborados', 'Trabajadores por Día/Turno', 'Días Suspendidos', 'Causa Suspensión FBM'],
      *(1..12).map do |m|
        s = sum_rows.find { |x| x['period_month'].to_i == m } || {}
        [MONTH_NAMES[m - 1], s['worked_days_month'].to_i, s['workers_per_day_shift'].to_i, s['suspended_days'].to_i, s['suspension_cause'] || 'NINGUNA']
      end,
      ['TOTAL DÍAS ANUALES', sum_rows.sum { |s| s['worked_days_month'].to_i }, '', sum_rows.sum { |s| s['suspended_days'].to_i }, '']
    ]

    # 6. E. EMPLEO
    sh_e = [
      ['Mes', 'Explotación (H)', 'Explotación (M)', 'Operación (H)', 'Operación (M)', 'Mantenimiento (H)', 'Mantenimiento (M)', 'Administración (H)', 'Administración (M)', 'Total Nómina', 'Contratistas'],
      *(1..12).map do |m|
        me = emp_rows.select { |e| e['period_month'].to_i == m }
        s = sum_rows.find { |x| x['period_month'].to_i == m } || {}
        c = ->(area, gen) { me.count { |e| e['mining_area'] == area && e['gender'] == gen } }
        [MONTH_NAMES[m - 1], c.call('EXPLOTACION', 'HOMBRE'), c.call('EXPLOTACION', 'MUJER'), c.call('OPERACION', 'HOMBRE'), c.call('OPERACION', 'MUJER'), c.call('MANTENIMIENTO', 'HOMBRE'), c.call('MANTENIMIENTO', 'MUJER'), c.call('ADMINISTRACION', 'HOMBRE'), c.call('ADMINISTRACION', 'MUJER'), me.size, s['active_contractors_count'].to_i]
      end
    ]

    # 7. E.1. CLASIFICACION
    latest_m = emp_rows.map { |e| e['period_month'].to_i }.max || 1
    latest_emp = emp_rows.select { |e| e['period_month'].to_i == latest_m }
    sh_e1 = [
      ['Documento', 'Trabajador', 'Área', 'Género', 'Vinculación', 'Grupo Cargo', 'Procedencia', 'En PILA'],
      *latest_emp.map { |e| [e['document_id'], e['employee_full_name'], e['mining_area'], e['gender'], e['contract_category'], e['role_group'], e['origin_region'].to_s, e['in_social_security_pila'] ? 'SI' : 'NO'] }
    ]

    # 8. F. SEGURIDAD INDUSTRIAL
    sh_f = [
      ['Mes', 'Accidentes', 'Casi Accidentes', 'Días Incap. Accidente Trabajo', 'Días Incap. Enfermedad Lab.', 'Días Incap. General', 'Días Ausencia', 'Días Perdidos Mortalidad'],
      *(1..12).map do |m|
        s = sum_rows.find { |x| x['period_month'].to_i == m } || {}
        ma = abs_rows.select { |a| a['period_month'].to_i == m }
        sum_t = ->(t) { ma.select { |a| a['absence_type'] == t }.sum { |a| a['days_absent'].to_f }.round(1) }
        [MONTH_NAMES[m - 1], s['accidents_count'].to_i, s['near_misses_count'].to_i, sum_t.call('INCAPACIDAD_ACCIDENTE_TRABAJO'), sum_t.call('INCAPACIDAD_ENFERMEDAD_LABORAL'), sum_t.call('INCAPACIDAD_GENERAL'), sum_t.call('AUSENCIA_TRABAJADOR'), s['fatality_lost_days'].to_i]
      end,
      [
        'TOTAL SEGURIDAD INDUSTRIAL',
        sum_rows.sum { |s| s['accidents_count'].to_i },
        sum_rows.sum { |s| s['near_misses_count'].to_i },
        abs_rows.select { |a| a['absence_type'] == 'INCAPACIDAD_ACCIDENTE_TRABAJO' }.sum { |a| a['days_absent'].to_f }.round(1),
        abs_rows.select { |a| a['absence_type'] == 'INCAPACIDAD_ENFERMEDAD_LABORAL' }.sum { |a| a['days_absent'].to_f }.round(1),
        abs_rows.select { |a| a['absence_type'] == 'INCAPACIDAD_GENERAL' }.sum { |a| a['days_absent'].to_f }.round(1),
        abs_rows.select { |a| a['absence_type'] == 'AUSENCIA_TRABAJADOR' }.sum { |a| a['days_absent'].to_f }.round(1),
        sum_rows.sum { |s| s['fatality_lost_days'].to_i }
      ]
    ]

    # 9. F.1. SEGURIDAD SOCIAL
    sh_f1 = [
      ['Mes', 'Nómina CSV', 'PILA Salud', 'PILA Pensión', 'PILA ARL', 'Contratistas', 'Contr. Salud', 'Contr. Pensión', 'Contr. ARL', 'Total Personal Activo'],
      *(1..12).map do |m|
        me_count = emp_rows.count { |e| e['period_month'].to_i == m }
        s = sum_rows.find { |x| x['period_month'].to_i == m } || {}
        [MONTH_NAMES[m - 1], me_count, s['pila_general_salud_count'].to_i, s['pila_general_pension_count'].to_i, s['pila_general_arl_count'].to_i, s['active_contractors_count'].to_i, s['pila_contractors_salud_count'].to_i, s['pila_contractors_pension_count'].to_i, s['pila_contractors_arl_count'].to_i, me_count + s['active_contractors_count'].to_i]
      end
    ]

    # 10. CONSOLIDADO_COMBUSTIBLES_REC
    rec_inv = inv_rows.select { |i| i['accounting_block'] == 'RECURSOS_COMBUSTIBLE' }
    sh_comb = [
      ['Fecha', 'Mes', 'Categoría', 'Concepto', 'Unidad', 'Cantidad', 'Valor Unitario ($)', 'Valor Total ($)', 'Proveedor', 'Factura'],
      *rec_inv.map { |i| [i['reception_or_purchase_date'], MONTH_NAMES[i['period_month'].to_i - 1], i['concept_category'], i['item_detail_concept'], i['unit_of_measure'], i['quantity'].to_f, i['unit_value'].to_f, i['total_value'].to_f, i['supplier_name'].to_s, i['invoice_file_name']] },
      ['TOTAL RECURSOS Y COMBUSTIBLE', '', '', '', '', rec_inv.sum { |i| i['quantity'].to_f }.round(2), '', rec_inv.sum { |i| i['total_value'].to_f }.round(2), '', '']
    ]

    # 11. CONSOLIDADO_COMPRAS_SST
    sst_inv = inv_rows.select { |i| i['accounting_block'] == 'SST' }
    sh_sst = [
      ['Fecha Compra', 'Mes', 'Concepto SST', 'Detalle', 'Cantidad', 'Valor Unitario ($)', 'Valor Total ($)', 'Proveedor', 'Anexo Factura'],
      *sst_inv.map { |i| [i['reception_or_purchase_date'], MONTH_NAMES[i['period_month'].to_i - 1], i['concept_category'], i['item_detail_concept'], i['quantity'].to_f, i['unit_value'].to_f, i['total_value'].to_f, i['supplier_name'].to_s, i['invoice_file_name']] },
      ['TOTAL INVERSIÓN SST', '', '', '', sst_inv.sum { |i| i['quantity'].to_f }.round(2), '', sst_inv.sum { |i| i['total_value'].to_f }.round(2), '', '']
    ]

    # 12. CONSOLIDADO_RESPEL_ANUAL
    sh_respel = build_respel_sheet_rows(respel)

    PureRubyXlsx.build([
      { name: 'AVANCE', rows: sh_avance },
      { name: 'B.3. CONSTRUCCION Y MONTAJE', rows: sh_b3 },
      { name: 'B.6. VOLUMEN ESTERIL', rows: sh_b6 },
      { name: 'C.1. PRODUCCION', rows: sh_c1 },
      { name: 'D. PROGRAMACION TRABAJO', rows: sh_d },
      { name: 'E. EMPLEO', rows: sh_e },
      { name: 'E.1. CLASIFICACION', rows: sh_e1 },
      { name: 'F. SEGURIDAD INDUSTRIAL', rows: sh_f },
      { name: 'F.1. SEGURIDAD SOCIAL', rows: sh_f1 },
      { name: 'CONSOLIDADO_COMBUSTIBLES_REC', rows: sh_comb },
      { name: 'CONSOLIDADO_COMPRAS_SST', rows: sh_sst },
      { name: 'CONSOLIDADO_RESPEL_ANUAL', rows: sh_respel }
    ])
  end

  def self.build_respel_sheet_rows(respel)
    rows = []
    rows << ['Fecha Almacenamiento', 'Mes', 'Tipo de Residuo', 'Corriente RESPEL', 'Cantidad Generada', 'Unidad', 'Volumen (m³)', 'Peso (kg)', 'Estado Disposición', 'Observaciones']
    respel[:records].each do |r|
      rows << [
        r['storage_date'],
        MONTH_NAMES[r['period_month'].to_i - 1],
        r['waste_name'],
        r['respel_code'].to_s,
        r['quantity_generated'].to_f.round(2),
        r['quantity_unit'].to_s,
        r['volume_m3'].to_f.round(3),
        r['weight_kg'].to_f.round(2),
        r['disposal_status'],
        r['observations'].to_s
      ]
    end
    rows << ['TOTAL REGISTROS ANUAL', '', '', '', respel[:kpis][:annual_quantity], '', respel[:kpis][:annual_volume_m3], respel[:kpis][:annual_weight_kg], respel[:kpis][:ideam_category][:label], '']
    rows << []
    rows << ['MATRIZ MENSUAL PESO (kg)', *MONTH_SHORT, 'Total Anual (kg)', 'Promedio Mensual (kg/mes)']
    respel[:matrix].each do |m|
      rows << [m[:waste_name], *m[:months].map { |x| x[:weight_kg] }, m[:total_weight_kg], m[:avg_monthly_kg]]
    end
    rows << ['TOTAL PESO MENSUAL (kg)', *(0..11).map { |i| respel[:matrix].sum { |m| m[:months][i][:weight_kg] }.round(2) }, respel[:kpis][:annual_weight_kg], respel[:kpis][:avg_monthly_kg]]
    rows
  end

  def self.build_respel_only_excel(db, tenant_id, year)
    respel = build_respel_response(db, tenant_id, year, nil)
    sh_detail = build_respel_sheet_rows(respel)
    sh_vol = [
      ['Tipo de Residuo', *MONTH_SHORT, 'Total Volumen (m³)'],
      *respel[:matrix].map { |m| [m[:waste_name], *m[:months].map { |x| x[:volume_m3] }, m[:total_volume_m3]] },
      ['TOTAL VOLUMEN (m³)', *(0..11).map { |i| respel[:matrix].sum { |m| m[:months][i][:volume_m3] }.round(3) }, respel[:kpis][:annual_volume_m3]]
    ]
    sh_qty = [
      ['Tipo de Residuo', 'Unidad', *MONTH_SHORT, 'Total Cantidad'],
      *respel[:matrix].map { |m| [m[:waste_name], m[:default_unit_label], *m[:months].map { |x| x[:quantity_generated] }, m[:total_quantity]] }
    ]
    PureRubyXlsx.build([
      { name: 'CONSOLIDADO_RESPEL_ANUAL', rows: sh_detail },
      { name: 'MATRIZ_VOLUMEN_M3', rows: sh_vol },
      { name: 'MATRIZ_CANTIDAD', rows: sh_qty }
    ])
  end

  # ----------------------------------------------------------------------------
  # DESPACHADOR DE RUTAS: /api/tenants/:tenantId/minero-ambiental/...
  # ----------------------------------------------------------------------------
  def self.handle(req, res, tenant_id)
    subpath = req.path.sub(%r{\A(?:/sst)?/api/tenants/[^/]+/minero-ambiental}, '')
    method = req.request_method

    begin
      raw_db = File.exist?(DB_FILE) ? JSON.parse(File.read(DB_FILE)) : {}
      claims = authorize_tenant!(req, tenant_id, raw_db)
      is_demo = is_demo_request?(req, tenant_id, claims)
      user_id = claims ? claims['user_id'] : 'usr-superadmin-1'

      # 0. Descarga segura de soportes adjuntos
      if method == 'GET' && subpath == '/files'
        rel_key = (req.query && req.query['key']).to_s
        safe_tenant = tenant_id.to_s.gsub(/[^a-zA-Z0-9_-]/, '')

        if defined?(STORAGE_ENGINE) && (rel_key.include?('/api/files/fil_') || rel_key.start_with?('fil_'))
          fetched = STORAGE_ENGINE.fetch_file_for_tenant(rel_key, requested_company_id: tenant_id)
          if fetched[:error] == :forbidden
            return json_res(res, 403, { ok: false, error: fetched[:message] })
          elsif !fetched[:ok]
            return json_res(res, 404, { ok: false, error: 'Archivo no encontrado.' })
          end
          bytes = STORAGE_ENGINE.read_decompressed_bytes(fetched[:abs_path], fetched[:gzipped])
          res.status = 200
          res['Content-Type'] = fetched[:meta]['mime_type'] || 'application/octet-stream'
          res['X-Content-Type-Options'] = 'nosniff'
          res['Content-Disposition'] = "inline; filename=\"#{fetched[:meta]['original_name'] || fetched[:meta]['stored_name']}\""
          res.body = bytes
          return
        end

        unless rel_key.start_with?("tenants/#{safe_tenant}/minero-ambiental/")
          return json_res(res, 403, { ok: false, error: 'Acceso denegado al archivo solicitado.' })
        end
        bytes = read_uploaded_file(is_demo, rel_key, tenant_id: tenant_id)
        return json_res(res, 404, { ok: false, error: 'Archivo no encontrado.' }) unless bytes
        ext = File.extname(rel_key).downcase
        mime = case ext
               when '.pdf' then 'application/pdf'
               when '.png' then 'image/png'
               when '.jpg', '.jpeg' then 'image/jpeg'
               when '.webp' then 'image/webp'
               when '.gif' then 'image/gif'
               when '.csv' then 'text/csv; charset=utf-8'
               else 'application/octet-stream'
               end
        res.status = 200
        res['Content-Type'] = mime
        res['X-Content-Type-Options'] = 'nosniff'
        res['Content-Disposition'] = "inline; filename=\"#{File.basename(rel_key)}\""
        res.body = bytes
        return
      end

      # 1. Catálogo RESPEL (GET / POST)
      if subpath == '/respel/catalog'
        if method == 'GET'
          cat = nil
          with_db_write(is_demo, tenant_id) do |db|
            seed_respel_for_tenant!(db, tenant_id)
            cat = db['mining_respel_catalog'].select { |c| c['tenant_id'] == tenant_id && c['is_active'] != false }
          end
          return json_res(res, 200, { ok: true, catalog: cat })
        elsif method == 'POST'
          payload = JSON.parse(req.body) rescue {}
          waste_name = payload['waste_name'].to_s.strip
          return json_res(res, 400, { ok: false, error: 'El nombre del residuo peligroso es obligatorio.' }) if waste_name.empty?

          created = nil
          duplicate = false
          with_db_write(is_demo, tenant_id) do |db|
            seed_respel_for_tenant!(db, tenant_id)
            existing = db['mining_respel_catalog'].find { |c| c['tenant_id'] == tenant_id && c['waste_name'].to_s.strip.downcase == waste_name.downcase }
            if existing
              existing['is_active'] = true
              created = existing
              duplicate = true
            else
              created = {
                'id' => "respel-#{SecureRandom.hex(8)}",
                'tenant_id' => tenant_id,
                'waste_name' => waste_name,
                'respel_code' => payload['respel_code'].to_s.strip,
                'default_unit_label' => (payload['default_unit_label'].to_s.strip.empty? ? 'Unidades' : payload['default_unit_label'].to_s.strip),
                'is_system_default' => false,
                'is_active' => true,
                'created_at' => now_bogota
              }
              db['mining_respel_catalog'] << created
            end
          end
          return json_res(res, duplicate ? 200 : 201, { ok: true, item: created, already_existed: duplicate })
        end
      end

      # 2. Overview anual
      if method == 'GET' && subpath =~ %r{\A/(\d{4})/overview\z}
        yr = $1.to_i
        overview = nil
        with_db_write(is_demo, tenant_id) do |db|
          seed_respel_for_tenant!(db, tenant_id)
          overview = build_overview(db, tenant_id, yr)
        end
        return json_res(res, 200, overview)
      end

      # 3. Exportaciones Excel (FBM + RESPEL y solo RESPEL)
      if method == 'GET' && subpath =~ %r{\A/(\d{4})/export-fbm-excel\z}
        yr = $1.to_i
        db = load_db(is_demo, tenant_id)
        seed_respel_for_tenant!(db, tenant_id)
        emp = (db['empresas'] || []).find { |e| e['id'] == tenant_id } || {}
        emp_slug = (emp['razonSocial'] || tenant_id).to_s.gsub(/[^a-zA-Z0-9_-]+/, '_').gsub(/\A_|_\z/, '')
        xlsx_bytes = build_fbm_excel(db, tenant_id, yr)
        res.status = 200
        res['Content-Type'] = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        res['Content-Disposition'] = "attachment; filename=\"FBM_y_RESPEL_Consolidado_#{emp_slug}_#{yr}.xlsx\""
        res['Content-Length'] = xlsx_bytes.bytesize.to_s
        res.body = xlsx_bytes
        return
      end

      if method == 'GET' && subpath =~ %r{\A/(\d{4})/respel/export-excel\z}
        yr = $1.to_i
        db = load_db(is_demo, tenant_id)
        seed_respel_for_tenant!(db, tenant_id)
        emp = (db['empresas'] || []).find { |e| e['id'] == tenant_id } || {}
        emp_slug = (emp['razonSocial'] || tenant_id).to_s.gsub(/[^a-zA-Z0-9_-]+/, '_').gsub(/\A_|_\z/, '')
        xlsx_bytes = build_respel_only_excel(db, tenant_id, yr)
        res.status = 200
        res['Content-Type'] = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        res['Content-Disposition'] = "attachment; filename=\"RESPEL_Consolidado_#{emp_slug}_#{yr}.xlsx\""
        res['Content-Length'] = xlsx_bytes.bytesize.to_s
        res.body = xlsx_bytes
        return
      end

      # 4. MENÚ 1: EXPLOTACIÓN
      if method == 'GET' && subpath =~ %r{\A/(\d{4})/explotacion\z}
        yr = $1.to_i
        db = load_db(is_demo, tenant_id)
        rows = (1..12).map do |m|
          found = db['mining_exploitation_monthly'].find { |r| r['tenant_id'] == tenant_id && r['period_year'].to_i == yr && r['period_month'].to_i == m }
          found || {
            'id' => nil, 'tenant_id' => tenant_id, 'period_year' => yr, 'period_month' => m,
            'raw_clay_sold_tons' => 0.0, 'raw_clay_production_tons' => 0.0, 'total_raw_clay_tons' => 0.0,
            'sterile_volume_m3' => 0.0, 'benefit_production_tons' => nil, 'transformation_production_tons' => nil,
            'observations' => ''
          }
        end
        meta = db['mining_annual_fbm_metadata'].find { |r| r['tenant_id'] == tenant_id && r['period_year'].to_i == yr } || {}
        totals = {
          sold_tons: rows.sum { |r| r['raw_clay_sold_tons'].to_f }.round(2),
          production_tons: rows.sum { |r| r['raw_clay_production_tons'].to_f }.round(2),
          total_tons: rows.sum { |r| r['total_raw_clay_tons'].to_f }.round(2),
          sterile_m3: rows.sum { |r| r['sterile_volume_m3'].to_f }.round(2)
        }
        return json_res(res, 200, { ok: true, year: yr, months: rows, totals: totals, annual_metadata: meta })
      end

      if %w[PUT POST].include?(method) && subpath =~ %r{\A/(\d{4})/explotacion/(\d{1,2})\z}
        yr = $1.to_i
        mo = $2.to_i
        return json_res(res, 400, { ok: false, error: 'Mes inválido (1-12).' }) unless (1..12).include?(mo)
        payload = JSON.parse(req.body) rescue {}
        sold = [payload['raw_clay_sold_tons'].to_f, 0.0].max.round(2)
        prod = [payload['raw_clay_production_tons'].to_f, 0.0].max.round(2)
        sterile = [payload['sterile_volume_m3'].to_f, 0.0].max.round(2)
        benefit = payload['benefit_production_tons'].to_s.strip.empty? ? nil : [payload['benefit_production_tons'].to_f, 0.0].max.round(2)
        transf = payload['transformation_production_tons'].to_s.strip.empty? ? nil : [payload['transformation_production_tons'].to_f, 0.0].max.round(2)

        saved = nil
        with_db_write(is_demo, tenant_id) do |db|
          idx = db['mining_exploitation_monthly'].index { |r| r['tenant_id'] == tenant_id && r['period_year'].to_i == yr && r['period_month'].to_i == mo }
          saved = {
            'id' => idx ? db['mining_exploitation_monthly'][idx]['id'] : "mexp-#{SecureRandom.hex(8)}",
            'tenant_id' => tenant_id,
            'period_year' => yr,
            'period_month' => mo,
            'raw_clay_sold_tons' => sold,
            'raw_clay_production_tons' => prod,
            'total_raw_clay_tons' => (sold + prod).round(2),
            'sterile_volume_m3' => sterile,
            'benefit_production_tons' => benefit,
            'transformation_production_tons' => transf,
            'observations' => payload['observations'].to_s.strip,
            'updated_by' => user_id,
            'updated_at' => now_bogota
          }
          if idx
            db['mining_exploitation_monthly'][idx] = saved
          else
            db['mining_exploitation_monthly'] << saved
          end
        end
        return json_res(res, 200, { ok: true, record: saved })
      end

      if %w[PUT POST].include?(method) && subpath =~ %r{\A/(\d{4})/metadata\z}
        yr = $1.to_i
        payload = JSON.parse(req.body) rescue {}
        score = payload['construction_goal_score_1_10'].to_s.strip.empty? ? nil : [[payload['construction_goal_score_1_10'].to_i, 1].max, 10].min
        saved = nil
        with_db_write(is_demo, tenant_id) do |db|
          idx = db['mining_annual_fbm_metadata'].index { |r| r['tenant_id'] == tenant_id && r['period_year'].to_i == yr }
          saved = {
            'id' => idx ? db['mining_annual_fbm_metadata'][idx]['id'] : "mmeta-#{SecureRandom.hex(8)}",
            'tenant_id' => tenant_id,
            'period_year' => yr,
            'initial_clay_stockpile_tons' => payload['initial_clay_stockpile_tons'].to_f.round(2),
            'final_clay_stockpile_tons' => payload['final_clay_stockpile_tons'].to_f.round(2),
            'benefit_initial_inv_tons' => payload['benefit_initial_inv_tons'].to_f.round(2),
            'benefit_final_inv_tons' => payload['benefit_final_inv_tons'].to_f.round(2),
            'transformation_initial_inv_tons' => payload['transformation_initial_inv_tons'].to_f.round(2),
            'transformation_final_inv_tons' => payload['transformation_final_inv_tons'].to_f.round(2),
            'max_monthly_plant_capacity_tons' => payload['max_monthly_plant_capacity_tons'].to_f.round(2),
            'clay_buyer_companies' => payload['clay_buyer_companies'].to_s.strip,
            'avg_unit_sale_price' => payload['avg_unit_sale_price'].to_f.round(2),
            'construction_goal_score_1_10' => score,
            'updated_by' => user_id,
            'updated_at' => now_bogota
          }
          if idx
            db['mining_annual_fbm_metadata'][idx] = saved
          else
            db['mining_annual_fbm_metadata'] << saved
          end
        end
        return json_res(res, 200, { ok: true, metadata: saved })
      end

      # 5. MENÚ 2: PERSONAL
      if method == 'GET' && subpath =~ %r{\A/(\d{4})/personal/(\d{1,2})\z}
        yr = $1.to_i
        mo = $2.to_i
        db = load_db(is_demo, tenant_id)
        emps = db['mining_payroll_employees_monthly'].select { |e| e['tenant_id'] == tenant_id && e['period_year'].to_i == yr && e['period_month'].to_i == mo }
        imports = db['mining_payroll_imports'].select { |i| i['tenant_id'] == tenant_id && i['period_year'].to_i == yr && i['period_month'].to_i == mo }
        summary = db['mining_workforce_monthly_summary'].find { |s| s['tenant_id'] == tenant_id && s['period_year'].to_i == yr && s['period_month'].to_i == mo } || {
          'worked_days_month' => 0, 'workers_per_day_shift' => 0, 'suspended_days' => 0, 'suspension_cause' => 'NINGUNA',
          'pila_general_salud_count' => 0, 'pila_general_pension_count' => 0, 'pila_general_arl_count' => 0,
          'active_contractors_count' => 0, 'pila_contractors_salud_count' => 0, 'pila_contractors_pension_count' => 0,
          'pila_contractors_arl_count' => 0, 'pila_support_file_s3_key' => nil,
          'accidents_count' => 0, 'near_misses_count' => 0, 'fatality_lost_days' => 0, 'accidents_by_cause_json' => {}
        }
        emp_map = emps.each_with_object({}) { |e, h| h[e['id']] = e }
        absences = db['mining_employee_absences_monthly']
          .select { |a| a['tenant_id'] == tenant_id && a['period_year'].to_i == yr && a['period_month'].to_i == mo }
          .map { |a| a.merge('employee_full_name' => (emp_map[a['payroll_employee_id']] || {})['employee_full_name'] || 'Trabajador', 'document_id' => (emp_map[a['payroll_employee_id']] || {})['document_id'] || '') }

        areas = %w[EXPLOTACION OPERACION MANTENIMIENTO ADMINISTRACION]
        matrix = areas.map do |ar|
          h = emps.count { |e| e['mining_area'] == ar && e['gender'] == 'HOMBRE' }
          m = emps.count { |e| e['mining_area'] == ar && e['gender'] == 'MUJER' }
          { area: ar, hombres: h, mujeres: m, total: h + m }
        end

        pila_expected = emps.count { |e| e['in_social_security_pila'] != false }
        pila_ok = emps.any? && summary['pila_general_salud_count'].to_i == pila_expected &&
                  summary['pila_general_pension_count'].to_i == pila_expected &&
                  summary['pila_general_arl_count'].to_i == pila_expected

        return json_res(res, 200, {
          ok: true, year: yr, month: mo,
          employees: emps, imports: imports, matrix: matrix,
          summary: summary, absences: absences,
          pila_check: {
            payroll_count: emps.size,
            expected_pila: pila_expected,
            contractors_count: summary['active_contractors_count'].to_i,
            total_active_personnel: emps.size + summary['active_contractors_count'].to_i,
            matched: pila_ok
          }
        })
      end

      if method == 'POST' && subpath =~ %r{\A/(\d{4})/personal/(\d{1,2})/payroll-import\z}
        yr = $1.to_i
        mo = $2.to_i
        payload = JSON.parse(req.body) rescue {}
        file_name = payload['file_name'].to_s.strip
        file_name = "nomina_#{yr}_#{format('%02d', mo)}.csv" if file_name.empty?
        rows_in = payload['rows']
        csv_text = payload['csv_text'].to_s

        parsed_rows = []
        if rows_in.is_a?(Array) && !rows_in.empty?
          parsed_rows = rows_in
        elsif !csv_text.strip.empty?
          sep = csv_text.lines.first.to_s.count(';') > csv_text.lines.first.to_s.count(',') ? ';' : ','
          CSV.parse(csv_text, headers: true, col_sep: sep) do |r|
            h = {}
            r.headers.each_with_index { |k, i| h[k.to_s.strip.downcase.tr('áéíóú ', 'aeiou_')] = r[i].to_s.strip }
            doc = h['identificacion'] || h['cedula'] || h['documento'] || h['document_id'] || ''
            nom = h['trabajador'] || h['nombre'] || h['nombre_completo'] || h['employee_full_name'] || ''
            next if doc.empty? && nom.empty?
            parsed_rows << {
              'employee_full_name' => nom.empty? ? "Trabajador #{doc}" : nom,
              'document_id' => doc.empty? ? "DOC-#{SecureRandom.hex(4)}" : doc,
              'mining_area' => h['area'] || h['mining_area'] || 'OPERACION',
              'gender' => h['genero'] || h['gender'] || h['sexo'] || 'HOMBRE',
              'contract_category' => h['tipo_vinculacion'] || h['contract_category'] || 'PERMANENTE',
              'role_group' => h['grupo_cargo'] || h['role_group'] || 'OPERARIO_OBRERO',
              'origin_region' => h['procedencia'] || h['origin_region'] || ''
            }
          end
        end

        return json_res(res, 400, { ok: false, error: 'El archivo CSV no contiene registros válidos de trabajadores.' }) if parsed_rows.empty?

        s3_key = save_uploaded_file(is_demo, tenant_id, yr, mo, 'personal', file_name, csv_text.empty? ? parsed_rows.to_json : csv_text, false)
        import_id = "mimp-#{SecureRandom.hex(8)}"
        count = 0

        with_db_write(is_demo, tenant_id) do |db|
          db['mining_payroll_imports'] << {
            'id' => import_id, 'tenant_id' => tenant_id, 'period_year' => yr, 'period_month' => mo,
            'file_name' => file_name, 'file_s3_key' => s3_key, 'total_rows' => parsed_rows.size,
            'uploaded_by' => user_id, 'uploaded_at' => now_bogota
          }
          # Reemplazar nómina del mes o hacer upsert por document_id
          parsed_rows.each do |r|
            doc = (r['document_id'] || r['identificacion'] || '').to_s.strip
            next if doc.empty?
            idx = db['mining_payroll_employees_monthly'].index do |e|
              e['tenant_id'] == tenant_id && e['period_year'].to_i == yr && e['period_month'].to_i == mo && e['document_id'].to_s == doc
            end
            rec = {
              'id' => idx ? db['mining_payroll_employees_monthly'][idx]['id'] : "mpemp-#{SecureRandom.hex(8)}",
              'tenant_id' => tenant_id, 'import_id' => import_id, 'period_year' => yr, 'period_month' => mo,
              'employee_full_name' => (r['employee_full_name'] || r['trabajador'] || doc).to_s.strip,
              'document_id' => doc,
              'mining_area' => normalize_area(r['mining_area'] || r['area']),
              'gender' => normalize_gender(r['gender'] || r['genero']),
              'contract_category' => normalize_contract(r['contract_category'] || r['tipo_vinculacion']),
              'role_group' => normalize_role_group(r['role_group'] || r['grupo_cargo']),
              'origin_region' => normalize_origin(r['origin_region'] || r['procedencia']),
              'in_social_security_pila' => r['in_social_security_pila'] != false
            }
            if idx
              db['mining_payroll_employees_monthly'][idx] = rec
            else
              db['mining_payroll_employees_monthly'] << rec
            end
            count += 1
          end
        end
        return json_res(res, 200, { ok: true, import_id: import_id, imported_count: count, file_s3_key: s3_key })
      end

      if method == 'POST' && subpath =~ %r{\A/(\d{4})/personal/(\d{1,2})/copy-previous\z}
        yr = $1.to_i
        mo = $2.to_i
        prev_yr = mo == 1 ? yr - 1 : yr
        prev_mo = mo == 1 ? 12 : mo - 1
        copied = 0
        with_db_write(is_demo, tenant_id) do |db|
          prev_emps = db['mining_payroll_employees_monthly'].select { |e| e['tenant_id'] == tenant_id && e['period_year'].to_i == prev_yr && e['period_month'].to_i == prev_mo }
          return json_res(res, 404, { ok: false, error: "No existe nómina cargada en #{MONTH_NAMES[prev_mo - 1]} #{prev_yr}." }) if prev_emps.empty?
          prev_emps.each do |pe|
            exists = db['mining_payroll_employees_monthly'].any? { |e| e['tenant_id'] == tenant_id && e['period_year'].to_i == yr && e['period_month'].to_i == mo && e['document_id'] == pe['document_id'] }
            next if exists
            db['mining_payroll_employees_monthly'] << pe.merge('id' => "mpemp-#{SecureRandom.hex(8)}", 'period_year' => yr, 'period_month' => mo)
            copied += 1
          end
        end
        return json_res(res, 200, { ok: true, copied_count: copied, from_year: prev_yr, from_month: prev_mo })
      end

      # CRUD individual y limpieza de empleados cargados en nómina mensual
      if method == 'POST' && subpath =~ %r{\A/(\d{4})/personal/(\d{1,2})/employees\z}
        yr = $1.to_i
        mo = $2.to_i
        payload = JSON.parse(req.body) rescue {}
        doc = (payload['document_id'] || payload['identificacion'] || '').to_s.strip
        nom = (payload['employee_full_name'] || payload['trabajador'] || '').to_s.strip
        return json_res(res, 400, { ok: false, error: 'El nombre y la identificación del trabajador son obligatorios.' }) if doc.empty? || nom.empty?

        created = nil
        duplicate_err = nil
        with_db_write(is_demo, tenant_id) do |db|
          exists = db['mining_payroll_employees_monthly'].any? do |e|
            e['tenant_id'] == tenant_id && e['period_year'].to_i == yr && e['period_month'].to_i == mo && e['document_id'].to_s.strip == doc
          end
          if exists
            duplicate_err = "Ya existe un trabajador con identificación #{doc} en #{MONTH_NAMES[mo - 1]} #{yr}."
          else
            created = {
              'id' => "mpemp-#{SecureRandom.hex(8)}",
              'tenant_id' => tenant_id,
              'import_id' => nil,
              'period_year' => yr,
              'period_month' => mo,
              'employee_full_name' => nom,
              'document_id' => doc,
              'mining_area' => normalize_area(payload['mining_area'] || payload['area']),
              'gender' => normalize_gender(payload['gender'] || payload['genero']),
              'contract_category' => normalize_contract(payload['contract_category'] || payload['tipo_vinculacion']),
              'role_group' => normalize_role_group(payload['role_group'] || payload['grupo_cargo']),
              'origin_region' => normalize_origin(payload['origin_region'] || payload['procedencia']),
              'in_social_security_pila' => payload['in_social_security_pila'] != false,
              'updated_at' => now_bogota
            }
            db['mining_payroll_employees_monthly'] << created
          end
        end
        return json_res(res, 409, { ok: false, error: duplicate_err }) if duplicate_err
        return json_res(res, 200, { ok: true, employee: created })
      end

      if %w[PUT PATCH].include?(method) && subpath =~ %r{\A/(\d{4})/personal/(\d{1,2})/employees/([^/]+)\z}
        yr = $1.to_i
        mo = $2.to_i
        emp_id = URI.decode_www_form_component($3)
        payload = JSON.parse(req.body) rescue {}
        doc = (payload['document_id'] || payload['identificacion'] || '').to_s.strip
        nom = (payload['employee_full_name'] || payload['trabajador'] || '').to_s.strip
        return json_res(res, 400, { ok: false, error: 'El nombre y la identificación del trabajador son obligatorios.' }) if doc.empty? || nom.empty?

        updated = nil
        err_status = nil
        err_msg = nil
        with_db_write(is_demo, tenant_id) do |db|
          idx = db['mining_payroll_employees_monthly'].index do |e|
            e['id'] == emp_id && e['tenant_id'] == tenant_id && e['period_year'].to_i == yr && e['period_month'].to_i == mo
          end
          unless idx
            err_status = 404
            err_msg = 'Trabajador no encontrado en la nómina del mes seleccionado.'
            next
          end
          collision = db['mining_payroll_employees_monthly'].any? do |e|
            e['id'] != emp_id && e['tenant_id'] == tenant_id && e['period_year'].to_i == yr && e['period_month'].to_i == mo && e['document_id'].to_s.strip == doc
          end
          if collision
            err_status = 409
            err_msg = "Ya existe otro trabajador con identificación #{doc} en #{MONTH_NAMES[mo - 1]} #{yr}."
            next
          end
          prev = db['mining_payroll_employees_monthly'][idx]
          updated = prev.merge(
            'employee_full_name' => nom,
            'document_id' => doc,
            'mining_area' => normalize_area(payload['mining_area'] || payload['area'] || prev['mining_area']),
            'gender' => normalize_gender(payload['gender'] || payload['genero'] || prev['gender']),
            'contract_category' => normalize_contract(payload['contract_category'] || payload['tipo_vinculacion'] || prev['contract_category']),
            'role_group' => normalize_role_group(payload['role_group'] || payload['grupo_cargo'] || prev['role_group']),
            'origin_region' => normalize_origin(payload.key?('origin_region') ? payload['origin_region'] : (payload.key?('procedencia') ? payload['procedencia'] : prev['origin_region'])),
            'in_social_security_pila' => payload.key?('in_social_security_pila') ? (payload['in_social_security_pila'] != false) : (prev['in_social_security_pila'] != false),
            'updated_at' => now_bogota
          )
          db['mining_payroll_employees_monthly'][idx] = updated
        end
        return json_res(res, err_status, { ok: false, error: err_msg }) if err_status
        return json_res(res, 200, { ok: true, employee: updated })
      end

      if method == 'DELETE' && subpath =~ %r{\A/(\d{4})/personal/(\d{1,2})/employees/([^/]+)\z}
        yr = $1.to_i
        mo = $2.to_i
        emp_id = URI.decode_www_form_component($3)
        deleted = false
        with_db_write(is_demo, tenant_id) do |db|
          before = db['mining_payroll_employees_monthly'].size
          db['mining_payroll_employees_monthly'].reject! do |e|
            e['id'] == emp_id && e['tenant_id'] == tenant_id && e['period_year'].to_i == yr && e['period_month'].to_i == mo
          end
          deleted = db['mining_payroll_employees_monthly'].size < before
          if deleted
            db['mining_employee_absences_monthly'].reject! do |a|
              a['payroll_employee_id'] == emp_id && a['tenant_id'] == tenant_id && a['period_year'].to_i == yr && a['period_month'].to_i == mo
            end
          end
        end
        return json_res(res, 404, { ok: false, error: 'Trabajador no encontrado en la nómina del mes.' }) unless deleted
        return json_res(res, 200, { ok: true, deleted_id: emp_id })
      end

      if method == 'DELETE' && subpath =~ %r{\A/(\d{4})/personal/(\d{1,2})/employees\z}
        yr = $1.to_i
        mo = $2.to_i
        removed_count = 0
        with_db_write(is_demo, tenant_id) do |db|
          before = db['mining_payroll_employees_monthly'].size
          db['mining_payroll_employees_monthly'].reject! do |e|
            e['tenant_id'] == tenant_id && e['period_year'].to_i == yr && e['period_month'].to_i == mo
          end
          removed_count = before - db['mining_payroll_employees_monthly'].size
          db['mining_employee_absences_monthly'].reject! do |a|
            a['tenant_id'] == tenant_id && a['period_year'].to_i == yr && a['period_month'].to_i == mo
          end
          db['mining_payroll_imports'].reject! do |imp|
            imp['tenant_id'] == tenant_id && imp['period_year'].to_i == yr && imp['period_month'].to_i == mo
          end
        end
        return json_res(res, 200, { ok: true, removed_count: removed_count })
      end

      if %w[PUT POST].include?(method) && subpath =~ %r{\A/(\d{4})/personal/(\d{1,2})/summary\z}
        yr = $1.to_i
        mo = $2.to_i
        payload = JSON.parse(req.body) rescue {}
        pila_key = nil
        if payload['pila_file_base64'] && !payload['pila_file_base64'].to_s.empty?
          pila_key = save_uploaded_file(is_demo, tenant_id, yr, mo, 'personal', payload['pila_file_name'] || 'planilla_pila.pdf', payload['pila_file_base64'], true)
        end

        saved = nil
        old_pila_key = nil
        with_db_write(is_demo, tenant_id) do |db|
          idx = db['mining_workforce_monthly_summary'].index { |s| s['tenant_id'] == tenant_id && s['period_year'].to_i == yr && s['period_month'].to_i == mo }
          existing = idx ? db['mining_workforce_monthly_summary'][idx] : {}
          old_pila_key = existing['pila_support_file_s3_key'] if pila_key && existing['pila_support_file_s3_key'] && existing['pila_support_file_s3_key'] != pila_key
          saved = {
            'id' => existing['id'] || "mwfs-#{SecureRandom.hex(8)}",
            'tenant_id' => tenant_id, 'period_year' => yr, 'period_month' => mo,
            'worked_days_month' => [[payload['worked_days_month'].to_i, 0].max, 31].min,
            'workers_per_day_shift' => [payload['workers_per_day_shift'].to_i, 0].max,
            'suspended_days' => [[payload['suspended_days'].to_i, 0].max, 31].min,
            'suspension_cause' => (payload['suspension_cause'].to_s.empty? ? 'NINGUNA' : payload['suspension_cause'].to_s),
            'pila_general_salud_count' => [payload['pila_general_salud_count'].to_i, 0].max,
            'pila_general_pension_count' => [payload['pila_general_pension_count'].to_i, 0].max,
            'pila_general_arl_count' => [payload['pila_general_arl_count'].to_i, 0].max,
            'active_contractors_count' => [payload['active_contractors_count'].to_i, 0].max,
            'pila_contractors_salud_count' => [payload['pila_contractors_salud_count'].to_i, 0].max,
            'pila_contractors_pension_count' => [payload['pila_contractors_pension_count'].to_i, 0].max,
            'pila_contractors_arl_count' => [payload['pila_contractors_arl_count'].to_i, 0].max,
            'pila_support_file_s3_key' => pila_key || existing['pila_support_file_s3_key'],
            'accidents_count' => [payload['accidents_count'].to_i, 0].max,
            'near_misses_count' => [payload['near_misses_count'].to_i, 0].max,
            'fatality_lost_days' => [payload['fatality_lost_days'].to_i, 0].max,
            'accidents_by_cause_json' => payload['accidents_by_cause_json'].is_a?(Hash) ? payload['accidents_by_cause_json'] : (existing['accidents_by_cause_json'] || {}),
            'updated_by' => user_id,
            'updated_at' => now_bogota
          }
          if idx
            db['mining_workforce_monthly_summary'][idx] = saved
          else
            db['mining_workforce_monthly_summary'] << saved
          end
        end
        release_uploaded_file(is_demo, old_pila_key, tenant_id) if old_pila_key
        return json_res(res, 200, { ok: true, summary: saved })
      end

      if method == 'POST' && subpath =~ %r{\A/(\d{4})/personal/(\d{1,2})/absences\z}
        yr = $1.to_i
        mo = $2.to_i
        payload = JSON.parse(req.body) rescue {}
        emp_id = payload['payroll_employee_id'].to_s.strip
        days = payload['days_absent'].to_f.round(1)
        return json_res(res, 400, { ok: false, error: 'Selecciona un trabajador y un número de días mayor a 0.' }) if emp_id.empty? || days <= 0

        created = nil
        with_db_write(is_demo, tenant_id) do |db|
          created = {
            'id' => "mabs-#{SecureRandom.hex(8)}",
            'tenant_id' => tenant_id, 'period_year' => yr, 'period_month' => mo,
            'payroll_employee_id' => emp_id,
            'absence_type' => payload['absence_type'].to_s.empty? ? 'AUSENCIA_TRABAJADOR' : payload['absence_type'].to_s,
            'days_absent' => days,
            'start_date' => payload['start_date'].to_s.empty? ? nil : payload['start_date'].to_s,
            'end_date' => payload['end_date'].to_s.empty? ? nil : payload['end_date'].to_s,
            'notes' => payload['notes'].to_s.strip,
            'created_at' => now_bogota
          }
          db['mining_employee_absences_monthly'] << created
        end
        return json_res(res, 201, { ok: true, absence: created })
      end

      if method == 'DELETE' && subpath =~ %r{\A/(\d{4})/personal/(\d{1,2})/absences/([^/]+)\z}
        abs_id = $3
        with_db_write(is_demo, tenant_id) do |db|
          db['mining_employee_absences_monthly'].reject! { |a| a['tenant_id'] == tenant_id && a['id'] == abs_id }
        end
        return json_res(res, 200, { ok: true })
      end

      # 6. MENÚ 3: CONTABLE
      if method == 'GET' && subpath =~ %r{\A/(\d{4})/contable/sst/download-zip\z}
        yr = $1.to_i
        mo = (req.query && req.query['month']).to_s.strip
        db = load_db(is_demo, tenant_id)
        invs = db['mining_accounting_invoices'].select do |i|
          i['tenant_id'] == tenant_id && i['period_year'].to_i == yr && i['accounting_block'] == 'SST' &&
            (mo.empty? || i['period_month'].to_i == mo.to_i)
        end
        files_hash = {}
        invs.each_with_index do |inv, idx|
          bytes = read_uploaded_file(is_demo, inv['invoice_file_s3_key'], tenant_id: tenant_id)
          next unless bytes
          fname = "#{format('%02d', inv['period_month'].to_i)}_#{inv['concept_category']}_#{idx + 1}_#{inv['invoice_file_name']}"
          files_hash[fname] = bytes
        end
        return json_res(res, 404, { ok: false, error: 'No hay facturas SST con soporte para el periodo seleccionado.' }) if files_hash.empty?
        zip_bytes = PureRubyZip.create_zip(files_hash)
        res.status = 200
        res['Content-Type'] = 'application/zip'
        res['Content-Disposition'] = "attachment; filename=\"Facturas_SST_#{yr}#{mo.empty? ? '' : "_M#{mo}"}.zip\""
        res['Content-Length'] = zip_bytes.bytesize.to_s
        res.body = zip_bytes
        return
      end

      if method == 'GET' && subpath =~ %r{\A/(\d{4})/contable\z}
        yr = $1.to_i
        mo = (req.query && req.query['month']).to_s.strip
        blk = (req.query && req.query['block']).to_s.strip
        db = load_db(is_demo, tenant_id)
        year_invs = db['mining_accounting_invoices'].select { |i| i['tenant_id'] == tenant_id && i['period_year'].to_i == yr }
        filtered = year_invs.select do |i|
          (mo.empty? || i['period_month'].to_i == mo.to_i) && (blk.empty? || i['accounting_block'] == blk)
        end.sort_by { |i| [i['reception_or_purchase_date'].to_s, i['created_at'].to_s] }.reverse

        by_cat = Hash.new { |h, k| h[k] = { quantity: 0.0, total_value: 0.0, count: 0 } }
        filtered.each do |i|
          cat = i['concept_category']
          by_cat[cat][:quantity] = (by_cat[cat][:quantity] + i['quantity'].to_f).round(2)
          by_cat[cat][:total_value] = (by_cat[cat][:total_value] + i['total_value'].to_f).round(2)
          by_cat[cat][:count] += 1
        end

        return json_res(res, 200, {
          ok: true, year: yr, month: mo.empty? ? nil : mo.to_i, block: blk.empty? ? nil : blk,
          invoices: filtered,
          summary_by_category: by_cat,
          totals: {
            filtered_total: filtered.sum { |i| i['total_value'].to_f }.round(2),
            annual_recursos_total: year_invs.select { |i| i['accounting_block'] == 'RECURSOS_COMBUSTIBLE' }.sum { |i| i['total_value'].to_f }.round(2),
            annual_sst_total: year_invs.select { |i| i['accounting_block'] == 'SST' }.sum { |i| i['total_value'].to_f }.round(2)
          }
        })
      end

      if method == 'POST' && subpath =~ %r{\A/(\d{4})/contable/invoices\z}
        yr = $1.to_i
        payload = JSON.parse(req.body) rescue {}
        b64 = payload['file_base64'].to_s
        fname = payload['file_name'].to_s.strip
        mime = payload['file_mime_type'].to_s.strip
        return json_res(res, 400, { ok: false, error: 'El anexo de factura (PDF o imagen) es obligatorio.' }) if b64.empty? || fname.empty?

        block = payload['accounting_block'].to_s == 'SST' ? 'SST' : 'RECURSOS_COMBUSTIBLE'
        date_str = payload['reception_or_purchase_date'].to_s.strip
        mo = payload['period_month'].to_i
        if date_str =~ /\A(\d{4})-(\d{2})-\d{2}\z/
          yr = $1.to_i
          mo = $2.to_i
        end
        mo = 1 unless (1..12).include?(mo)

        s3_key = save_uploaded_file(is_demo, tenant_id, yr, mo, block.downcase, fname, b64, true)
        qty = [payload['quantity'].to_f, 0.0].max.round(2)
        uval = [payload['unit_value'].to_f, 0.0].max.round(2)
        tval = payload['total_value'].to_s.strip.empty? ? (qty * uval).round(2) : [payload['total_value'].to_f, 0.0].max.round(2)

        created = nil
        with_db_write(is_demo, tenant_id) do |db|
          created = {
            'id' => "minv-#{SecureRandom.hex(8)}",
            'tenant_id' => tenant_id, 'period_year' => yr, 'period_month' => mo,
            'accounting_block' => block,
            'reception_or_purchase_date' => date_str.empty? ? "#{yr}-#{format('%02d', mo)}-01" : date_str,
            'invoice_number' => payload['invoice_number'].to_s.strip,
            'supplier_name' => payload['supplier_name'].to_s.strip,
            'concept_category' => payload['concept_category'].to_s.strip,
            'item_detail_concept' => payload['item_detail_concept'].to_s.strip,
            'unit_of_measure' => payload['unit_of_measure'].to_s.strip,
            'quantity' => qty, 'unit_value' => uval, 'total_value' => tval,
            'intervention_location' => payload['intervention_location'].to_s.strip,
            'intervention_area_m2' => payload['intervention_area_m2'].to_s.strip.empty? ? nil : payload['intervention_area_m2'].to_f.round(2),
            'invoice_file_s3_key' => s3_key, 'invoice_file_name' => fname,
            'invoice_mime_type' => mime.empty? ? 'application/pdf' : mime,
            'created_by' => user_id, 'created_at' => now_bogota
          }
          db['mining_accounting_invoices'] << created
        end
        return json_res(res, 201, { ok: true, invoice: created })
      end

      if method == 'DELETE' && subpath =~ %r{\A/(\d{4})/contable/invoices/([^/]+)\z}
        inv_id = $2
        removed_keys = []
        with_db_write(is_demo, tenant_id) do |db|
          db['mining_accounting_invoices'].reject! do |i|
            if i['tenant_id'] == tenant_id && i['id'] == inv_id
              removed_keys << i['invoice_file_s3_key'] if i['invoice_file_s3_key']
              true
            else
              false
            end
          end
        end
        removed_keys.each { |k| release_uploaded_file(is_demo, k, tenant_id) }
        return json_res(res, 200, { ok: true })
      end

      # 7. MENÚ 4: RESPEL
      if method == 'GET' && subpath =~ %r{\A/(\d{4})/respel\z}
        yr = $1.to_i
        mo = (req.query && req.query['month']).to_s.strip
        data = nil
        with_db_write(is_demo, tenant_id) do |db|
          seed_respel_for_tenant!(db, tenant_id)
          data = build_respel_response(db, tenant_id, yr, mo.empty? ? nil : mo.to_i)
        end
        return json_res(res, 200, data)
      end

      if method == 'POST' && subpath =~ %r{\A/(\d{4})/respel/records\z}
        yr = $1.to_i
        payload = JSON.parse(req.body) rescue {}
        cat_id = payload['waste_catalog_id'].to_s.strip
        sdate = payload['storage_date'].to_s.strip
        return json_res(res, 400, { ok: false, error: 'Residuo y fecha de almacenamiento son obligatorios.' }) if cat_id.empty? || sdate.empty?

        mo = payload['period_month'].to_i
        if sdate =~ /\A(\d{4})-(\d{2})-\d{2}\z/
          yr = $1.to_i
          mo = $2.to_i
        end
        mo = 1 unless (1..12).include?(mo)

        cert_key = nil
        if payload['certificate_base64'] && !payload['certificate_base64'].to_s.empty?
          cert_key = save_uploaded_file(is_demo, tenant_id, yr, mo, 'respel', payload['certificate_file_name'] || 'certificado_respel.pdf', payload['certificate_base64'], true)
        end

        created = nil
        with_db_write(is_demo, tenant_id) do |db|
          seed_respel_for_tenant!(db, tenant_id)
          cat = db['mining_respel_catalog'].find { |c| c['tenant_id'] == tenant_id && c['id'] == cat_id }
          return json_res(res, 404, { ok: false, error: 'Residuo no encontrado en el catálogo de la empresa.' }) unless cat
          created = {
            'id' => "mresp-#{SecureRandom.hex(8)}",
            'tenant_id' => tenant_id, 'period_year' => yr, 'period_month' => mo,
            'waste_catalog_id' => cat_id,
            'storage_date' => sdate,
            'volume_m3' => [payload['volume_m3'].to_f, 0.0].max.round(3),
            'weight_kg' => [payload['weight_kg'].to_f, 0.0].max.round(2),
            'quantity_generated' => [payload['quantity_generated'].to_f, 0.0].max.round(2),
            'quantity_unit' => payload['quantity_unit'].to_s.strip.empty? ? cat['default_unit_label'] : payload['quantity_unit'].to_s.strip,
            'disposal_status' => payload['disposal_status'].to_s == 'ENTREGADO_GESTOR_AUTORIZADO' ? 'ENTREGADO_GESTOR_AUTORIZADO' : 'ALMACENADO',
            'certificate_s3_key' => cert_key,
            'observations' => payload['observations'].to_s.strip,
            'created_by' => user_id,
            'created_at' => now_bogota
          }
          db['mining_respel_records_monthly'] << created
        end
        return json_res(res, 201, { ok: true, record: created })
      end

      if method == 'PUT' && subpath =~ %r{\A/(\d{4})/respel/records/([^/]+)\z}
        yr = $1.to_i
        rec_id = $2
        payload = JSON.parse(req.body) rescue {}
        updated = nil
        with_db_write(is_demo, tenant_id) do |db|
          idx = db['mining_respel_records_monthly'].index { |r| r['tenant_id'] == tenant_id && r['id'] == rec_id }
          return json_res(res, 404, { ok: false, error: 'Registro RESPEL no encontrado.' }) unless idx
          orig = db['mining_respel_records_monthly'][idx]
          sdate = payload['storage_date'].to_s.strip.empty? ? orig['storage_date'] : payload['storage_date'].to_s.strip
          mo = orig['period_month'].to_i
          if sdate =~ /\A(\d{4})-(\d{2})-\d{2}\z/
            yr = $1.to_i
            mo = $2.to_i
          end
          cert_key = orig['certificate_s3_key']
          old_cert_key = nil
          if payload['certificate_base64'] && !payload['certificate_base64'].to_s.empty?
            old_cert_key = cert_key
            cert_key = save_uploaded_file(is_demo, tenant_id, yr, mo, 'respel', payload['certificate_file_name'] || 'certificado_respel.pdf', payload['certificate_base64'], true, replace_ref: old_cert_key)
          end
          updated = orig.merge(
            'period_year' => yr, 'period_month' => mo,
            'waste_catalog_id' => payload['waste_catalog_id'].to_s.empty? ? orig['waste_catalog_id'] : payload['waste_catalog_id'].to_s,
            'storage_date' => sdate,
            'volume_m3' => payload.key?('volume_m3') ? [payload['volume_m3'].to_f, 0.0].max.round(3) : orig['volume_m3'],
            'weight_kg' => payload.key?('weight_kg') ? [payload['weight_kg'].to_f, 0.0].max.round(2) : orig['weight_kg'],
            'quantity_generated' => payload.key?('quantity_generated') ? [payload['quantity_generated'].to_f, 0.0].max.round(2) : orig['quantity_generated'],
            'quantity_unit' => payload.key?('quantity_unit') ? payload['quantity_unit'].to_s.strip : orig['quantity_unit'],
            'disposal_status' => payload.key?('disposal_status') ? payload['disposal_status'].to_s : orig['disposal_status'],
            'certificate_s3_key' => cert_key,
            'observations' => payload.key?('observations') ? payload['observations'].to_s.strip : orig['observations']
          )
          db['mining_respel_records_monthly'][idx] = updated
        end
        return json_res(res, 200, { ok: true, record: updated })
      end

      if method == 'DELETE' && subpath =~ %r{\A/(\d{4})/respel/records/([^/]+)\z}
        rec_id = $2
        removed_keys = []
        with_db_write(is_demo, tenant_id) do |db|
          db['mining_respel_records_monthly'].reject! do |r|
            if r['tenant_id'] == tenant_id && r['id'] == rec_id
              removed_keys << r['certificate_s3_key'] if r['certificate_s3_key']
              true
            else
              false
            end
          end
        end
        removed_keys.each { |k| release_uploaded_file(is_demo, k, tenant_id) }
        return json_res(res, 200, { ok: true })
      end

      # 8. MENÚ 5: COMPENSACIÓN AMBIENTAL (CAR — DOC-AMB-001)
      if method == 'GET' && subpath == '/compensacion'
        include_bit = (req.query && req.query['include_bitacora'].to_s == 'true')
        data = nil
        with_db_write(is_demo, tenant_id) do |db|
          seed_compensacion_for_tenant!(db, tenant_id)
          data = build_compensacion_dashboard(db, tenant_id, include_bitacora: include_bit)
        end
        return json_res(res, 200, data)
      end

      if method == 'GET' && subpath == '/compensacion/export-excel'
        db = load_db(is_demo, tenant_id)
        seed_compensacion_for_tenant!(db, tenant_id)
        emp = (db['empresas'] || []).find { |e| e['id'] == tenant_id } || {}
        emp_slug = (emp['razonSocial'] || tenant_id).to_s.gsub(/[^a-zA-Z0-9_-]+/, '_').gsub(/\A_|_\z/, '')
        fecha_str = Time.now.getlocal('-05:00').strftime('%Y%m%d')
        xlsx_bytes = build_compensacion_excel(db, tenant_id)
        res.status = 200
        res['Content-Type'] = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        res['Content-Disposition'] = "attachment; filename=\"Compensacion_Ambiental_CAR_#{emp_slug}_#{fecha_str}.xlsx\""
        res['Content-Length'] = xlsx_bytes.bytesize.to_s
        res.body = xlsx_bytes
        return
      end

      if method == 'POST' && subpath == '/compensacion/especies'
        payload = JSON.parse(req.body) rescue {}
        comun = payload['especie_comun'].to_s.strip
        cientifica = payload['especie_cientifica'].to_s.strip
        return json_res(res, 400, { ok: false, error: 'El nombre común de la especie es obligatorio.' }) if comun.empty?

        meta = [payload['meta_individuos'].to_i, 0].max
        prefijo = payload['prefijo_codigo'].to_s.strip.gsub(/[^a-zA-Z0-9]/, '').upcase
        prefijo = comun.tr('ÁÉÍÓÚáéíóúÑñ', 'AEIOUaeiouNn').gsub(/[^a-zA-Z]/, '')[0, 3].to_s.upcase if prefijo.empty?
        prefijo = 'ARB' if prefijo.empty?

        created = nil
        already = false
        with_db_write(is_demo, tenant_id) do |db|
          seed_compensacion_for_tenant!(db, tenant_id)
          existing = db['compensacion_especies'].find { |e| e['tenant_id'] == tenant_id && e['especie_comun'].to_s.strip.downcase == comun.downcase }
          if existing
            existing['activo'] = true
            existing['especie_cientifica'] = cientifica unless cientifica.empty?
            existing['meta_individuos'] = meta if payload.key?('meta_individuos')
            existing['prefijo_codigo'] = prefijo unless payload['prefijo_codigo'].to_s.strip.empty?
            created = existing
            already = true
          else
            created = {
              'id' => "cesp-#{SecureRandom.hex(8)}",
              'tenant_id' => tenant_id,
              'especie_comun' => comun,
              'especie_cientifica' => cientifica.empty? ? comun : cientifica,
              'prefijo_codigo' => prefijo,
              'meta_individuos' => meta,
              'es_base_plan' => false,
              'activo' => true,
              'created_at' => now_bogota
            }
            db['compensacion_especies'] << created
          end
        end
        return json_res(res, already ? 200 : 201, { ok: true, especie: created, already_existed: already })
      end

      if method == 'POST' && subpath == '/compensacion/individuos'
        payload = JSON.parse(req.body) rescue {}
        cod = payload['codificacion'].to_s.strip.upcase
        esp_comun = payload['especie_comun'].to_s.strip
        esp_cient = payload['especie_cientifica'].to_s.strip
        f_siembra = payload['fecha_siembra'].to_s.strip
        f_siembra = Time.now.getlocal('-05:00').strftime('%Y-%m-%d') if f_siembra.empty?
        return json_res(res, 400, { ok: false, error: 'La codificación y la especie son obligatorias.' }) if cod.empty? || esp_comun.empty?

        estado = normalize_compensacion_estado(payload['estado_fitosanitario'])
        h_ini = [payload['altura_inicial'].to_f, 0.0].max.round(1)
        h_act = payload['altura_actual'].to_s.strip.empty? ? h_ini : [payload['altura_actual'].to_f, 0.0].max.round(1)
        repuesto = (estado == 'REPUESTO') || (payload['estado_reposicion'] == true)

        yr = f_siembra =~ /\A(\d{4})-(\d{2})/ ? $1.to_i : Time.now.year
        mo = f_siembra =~ /\A(\d{4})-(\d{2})/ ? $2.to_i : Time.now.month
        foto_key = nil
        if payload['foto_principal_base64'] && !payload['foto_principal_base64'].to_s.empty?
          raw_fn = payload['foto_principal_name'].to_s.strip
          raw_fn = "#{cod}_siembra.jpg" if raw_fn.empty?
          foto_key = save_uploaded_file(is_demo, tenant_id, yr, mo, 'compensacion_individuos', "#{SecureRandom.hex(3)}_#{raw_fn}", payload['foto_principal_base64'], true)
        end

        created = nil
        with_db_write(is_demo, tenant_id) do |db|
          seed_compensacion_for_tenant!(db, tenant_id)
          dup = db['compensacion_individuos'].any? { |i| i['tenant_id'] == tenant_id && i['codificacion'].to_s.strip.downcase == cod.downcase }
          return json_res(res, 409, { ok: false, error: "Ya existe un individuo registrado con la codificación #{cod}." }) if dup

          cat = db['compensacion_especies'].find { |e| e['tenant_id'] == tenant_id && e['especie_comun'].to_s.strip.downcase == esp_comun.downcase }
          esp_cient = cat['especie_cientifica'] if esp_cient.empty? && cat

          created = {
            'id' => "cind-#{SecureRandom.hex(8)}",
            'tenant_id' => tenant_id,
            'codificacion' => cod,
            'especie_comun' => cat ? cat['especie_comun'] : esp_comun,
            'especie_cientifica' => esp_cient.empty? ? esp_comun : esp_cient,
            'fecha_siembra' => f_siembra,
            'estado_fitosanitario' => estado,
            'altura_inicial' => h_ini,
            'altura_actual' => h_act,
            'foto_principal_url' => foto_key,
            'estado_reposicion' => repuesto,
            'rumbo_grados' => payload['rumbo_grados'].to_s.strip,
            'rumbo_direccion' => payload['rumbo_direccion'].to_s.strip.upcase,
            'latitud' => payload['latitud'].to_s.strip,
            'latitud_direccion' => (payload['latitud_direccion'].to_s.strip.upcase.empty? ? 'N' : payload['latitud_direccion'].to_s.strip.upcase),
            'longitud' => payload['longitud'].to_s.strip,
            'longitud_direccion' => (payload['longitud_direccion'].to_s.strip.upcase.empty? ? 'O' : payload['longitud_direccion'].to_s.strip.upcase),
            'gps_precision_m' => payload['gps_precision_m'].nil? || payload['gps_precision_m'].to_s.strip.empty? ? nil : payload['gps_precision_m'].to_f.round(1),
            'gps_altitud_m' => payload['gps_altitud_m'].nil? || payload['gps_altitud_m'].to_s.strip.empty? ? nil : payload['gps_altitud_m'].to_f.round(1),
            'gps_medido_at' => payload['gps_medido_at'].to_s.strip.empty? ? nil : payload['gps_medido_at'].to_s.strip,
            'observaciones' => payload['observaciones'].to_s.strip,
            'created_by' => user_id,
            'created_at' => now_bogota,
            'updated_at' => now_bogota
          }
          db['compensacion_individuos'] << created
        end
        return json_res(res, 201, { ok: true, individuo: created })
      end

      if method == 'POST' && subpath == '/compensacion/individuos/bulk'
        payload = JSON.parse(req.body) rescue {}
        mode = payload['mode'].to_s.strip.downcase
        created_count = 0
        updated_count = 0
        today_str = Time.now.getlocal('-05:00').strftime('%Y-%m-%d')

        with_db_write(is_demo, tenant_id) do |db|
          seed_compensacion_for_tenant!(db, tenant_id)
          catalog = db['compensacion_especies'].select { |e| e['tenant_id'] == tenant_id && e['activo'] != false }

          if mode == 'batch'
            esp_comun = payload['especie_comun'].to_s.strip
            return json_res(res, 400, { ok: false, error: 'Selecciona una especie para generar el lote.' }) if esp_comun.empty?
            count = [[payload['count'].to_i, 1].max, 200].min
            f_siembra = payload['fecha_siembra'].to_s.strip
            f_siembra = today_str if f_siembra.empty?
            h_ini = [payload['altura_inicial'].to_f, 0.0].max.round(1)
            estado = normalize_compensacion_estado(payload['estado_fitosanitario'])
            obs = payload['observaciones'].to_s.strip

            cat = catalog.find { |e| e['especie_comun'].to_s.strip.downcase == esp_comun.downcase }
            prefijo = payload['prefijo_codigo'].to_s.strip.upcase
            prefijo = cat['prefijo_codigo'] if prefijo.empty? && cat
            prefijo = esp_comun.gsub(/[^a-zA-Z]/, '')[0, 3].to_s.upcase if prefijo.empty?
            prefijo = 'ARB' if prefijo.empty?
            esp_cient = cat ? cat['especie_cientifica'] : (payload['especie_cientifica'].to_s.strip.empty? ? esp_comun : payload['especie_cientifica'].to_s.strip)

            tenant_inds = db['compensacion_individuos'].select { |i| i['tenant_id'] == tenant_id }
            count.times do
              cod = next_code_for_prefix(tenant_inds, prefijo)
              rec = {
                'id' => "cind-#{SecureRandom.hex(8)}",
                'tenant_id' => tenant_id,
                'codificacion' => cod,
                'especie_comun' => cat ? cat['especie_comun'] : esp_comun,
                'especie_cientifica' => esp_cient,
                'fecha_siembra' => f_siembra,
                'estado_fitosanitario' => estado,
                'altura_inicial' => h_ini,
                'altura_actual' => h_ini,
                'foto_principal_url' => nil,
                'estado_reposicion' => (estado == 'REPUESTO'),
                'observaciones' => obs,
                'created_by' => user_id,
                'created_at' => now_bogota,
                'updated_at' => now_bogota
              }
              db['compensacion_individuos'] << rec
              tenant_inds << rec
              created_count += 1
            end
          else
            csv_text = payload['csv_text'].to_s.sub(/\A\xEF\xBB\xBF/, '')
            return json_res(res, 400, { ok: false, error: 'Proporciona un archivo CSV válido con registros de árboles.' }) if csv_text.strip.empty?
            sep = csv_text.lines.first.to_s.count(';') > csv_text.lines.first.to_s.count(',') ? ';' : ','
            tenant_inds = db['compensacion_individuos'].select { |i| i['tenant_id'] == tenant_id }

            CSV.parse(csv_text, headers: true, col_sep: sep) do |row|
              h = {}
              row.headers.each_with_index { |k, i| h[k.to_s.strip.downcase.tr('áéíóú ', 'aeiou_')] = row[i].to_s.strip }
              esp_comun = h['especie_comun'] || h['especie'] || h['nombre_comun'] || ''
              cod = (h['codificacion'] || h['codigo'] || h['code'] || '').upcase
              next if esp_comun.empty? && cod.empty?

              cat = catalog.find { |e| e['especie_comun'].to_s.strip.downcase == esp_comun.downcase }
              if cod.empty?
                pfx = cat ? cat['prefijo_codigo'] : esp_comun.gsub(/[^a-zA-Z]/, '')[0, 3].to_s.upcase
                cod = next_code_for_prefix(tenant_inds, pfx)
              end
              esp_comun = cat['especie_comun'] if cat
              esp_cient = (h['especie_cientifica'] || h['nombre_cientifico'] || '').strip
              esp_cient = cat['especie_cientifica'] if esp_cient.empty? && cat
              esp_cient = esp_comun if esp_cient.empty?
              f_siembra = (h['fecha_siembra'] || h['fecha'] || '').strip
              f_siembra = today_str if f_siembra.empty?
              h_ini = [(h['altura_inicial'] || h['altura_inicial_cm'] || '30').to_f, 0.0].max.round(1)
              h_act_raw = h['altura_actual'] || h['altura_actual_cm'] || h['altura'] || ''
              h_act = h_act_raw.empty? ? h_ini : [h_act_raw.to_f, 0.0].max.round(1)
              estado = normalize_compensacion_estado(h['estado_fitosanitario'] || h['estado'] || 'SANO')
              obs = (h['observaciones'] || h['notas'] || '').strip

              idx = db['compensacion_individuos'].index { |i| i['tenant_id'] == tenant_id && i['codificacion'].to_s.strip.downcase == cod.downcase }
              if idx
                orig = db['compensacion_individuos'][idx]
                db['compensacion_individuos'][idx] = orig.merge(
                  'especie_comun' => esp_comun.empty? ? orig['especie_comun'] : esp_comun,
                  'especie_cientifica' => esp_cient.empty? ? orig['especie_cientifica'] : esp_cient,
                  'fecha_siembra' => f_siembra,
                  'estado_fitosanitario' => estado,
                  'altura_inicial' => h_ini,
                  'altura_actual' => h_act,
                  'estado_reposicion' => orig['estado_reposicion'] || (estado == 'REPUESTO'),
                  'observaciones' => obs.empty? ? orig['observaciones'] : obs,
                  'updated_at' => now_bogota
                )
                updated_count += 1
              else
                rec = {
                  'id' => "cind-#{SecureRandom.hex(8)}",
                  'tenant_id' => tenant_id,
                  'codificacion' => cod,
                  'especie_comun' => esp_comun.empty? ? 'Nativa' : esp_comun,
                  'especie_cientifica' => esp_cient,
                  'fecha_siembra' => f_siembra,
                  'estado_fitosanitario' => estado,
                  'altura_inicial' => h_ini,
                  'altura_actual' => h_act,
                  'foto_principal_url' => nil,
                  'estado_reposicion' => (estado == 'REPUESTO'),
                  'observaciones' => obs,
                  'created_by' => user_id,
                  'created_at' => now_bogota,
                  'updated_at' => now_bogota
                }
                db['compensacion_individuos'] << rec
                tenant_inds << rec
                created_count += 1
              end
            end
          end
        end
        return json_res(res, 200, { ok: true, created_count: created_count, updated_count: updated_count })
      end

      if method == 'PUT' && subpath =~ %r{\A/compensacion/individuos/([^/]+)\z}
        ind_id = $1
        payload = JSON.parse(req.body) rescue {}
        updated = nil
        with_db_write(is_demo, tenant_id) do |db|
          idx = db['compensacion_individuos'].index { |i| i['tenant_id'] == tenant_id && i['id'] == ind_id }
          return json_res(res, 404, { ok: false, error: 'Individuo arbóreo no encontrado.' }) unless idx
          orig = db['compensacion_individuos'][idx]

          new_cod = payload['codificacion'].to_s.strip.upcase
          new_cod = orig['codificacion'] if new_cod.empty?
          if new_cod.downcase != orig['codificacion'].to_s.downcase
            dup = db['compensacion_individuos'].any? { |i| i['tenant_id'] == tenant_id && i['id'] != ind_id && i['codificacion'].to_s.strip.downcase == new_cod.downcase }
            return json_res(res, 409, { ok: false, error: "Ya existe otro individuo con la codificación #{new_cod}." }) if dup
          end

          esp_comun = payload['especie_comun'].to_s.strip
          esp_comun = orig['especie_comun'] if esp_comun.empty?
          esp_cient = payload['especie_cientifica'].to_s.strip
          if esp_cient.empty?
            cat = db['compensacion_especies'].find { |e| e['tenant_id'] == tenant_id && e['especie_comun'].to_s.strip.downcase == esp_comun.downcase }
            esp_cient = cat ? cat['especie_cientifica'] : orig['especie_cientifica']
          end

          f_siembra = payload['fecha_siembra'].to_s.strip
          f_siembra = orig['fecha_siembra'] if f_siembra.empty?
          estado = payload.key?('estado_fitosanitario') ? normalize_compensacion_estado(payload['estado_fitosanitario']) : orig['estado_fitosanitario']
          h_ini = payload.key?('altura_inicial') ? [payload['altura_inicial'].to_f, 0.0].max.round(1) : orig['altura_inicial'].to_f
          h_act = payload.key?('altura_actual') ? [payload['altura_actual'].to_f, 0.0].max.round(1) : orig['altura_actual'].to_f

          foto_key = orig['foto_principal_url']
          if payload['foto_principal_base64'] && !payload['foto_principal_base64'].to_s.empty?
            yr = f_siembra =~ /\A(\d{4})-(\d{2})/ ? $1.to_i : Time.now.year
            mo = f_siembra =~ /\A(\d{4})-(\d{2})/ ? $2.to_i : Time.now.month
            raw_fn = payload['foto_principal_name'].to_s.strip
            raw_fn = "#{new_cod}_principal.jpg" if raw_fn.empty?
            foto_key = save_uploaded_file(is_demo, tenant_id, yr, mo, 'compensacion_individuos', "#{SecureRandom.hex(3)}_#{raw_fn}", payload['foto_principal_base64'], true, replace_ref: foto_key)
          end

          rep_flag = if payload.key?('estado_reposicion')
                       payload['estado_reposicion'] == true || estado == 'REPUESTO'
                     else
                       orig['estado_reposicion'] == true || estado == 'REPUESTO'
                     end

          updated = orig.merge(
            'codificacion' => new_cod,
            'especie_comun' => esp_comun,
            'especie_cientifica' => esp_cient,
            'fecha_siembra' => f_siembra,
            'estado_fitosanitario' => estado,
            'altura_inicial' => h_ini,
            'altura_actual' => h_act,
            'foto_principal_url' => foto_key,
            'estado_reposicion' => rep_flag,
            'rumbo_grados' => payload.key?('rumbo_grados') ? payload['rumbo_grados'].to_s.strip : orig['rumbo_grados'].to_s,
            'rumbo_direccion' => payload.key?('rumbo_direccion') ? payload['rumbo_direccion'].to_s.strip.upcase : orig['rumbo_direccion'].to_s,
            'latitud' => payload.key?('latitud') ? payload['latitud'].to_s.strip : orig['latitud'].to_s,
            'latitud_direccion' => payload.key?('latitud_direccion') ? payload['latitud_direccion'].to_s.strip.upcase : (orig['latitud_direccion'].to_s.empty? ? 'N' : orig['latitud_direccion'].to_s),
            'longitud' => payload.key?('longitud') ? payload['longitud'].to_s.strip : orig['longitud'].to_s,
            'longitud_direccion' => payload.key?('longitud_direccion') ? payload['longitud_direccion'].to_s.strip.upcase : (orig['longitud_direccion'].to_s.empty? ? 'O' : orig['longitud_direccion'].to_s),
            'gps_precision_m' => payload.key?('gps_precision_m') ? (payload['gps_precision_m'].nil? || payload['gps_precision_m'].to_s.strip.empty? ? nil : payload['gps_precision_m'].to_f.round(1)) : orig['gps_precision_m'],
            'gps_altitud_m' => payload.key?('gps_altitud_m') ? (payload['gps_altitud_m'].nil? || payload['gps_altitud_m'].to_s.strip.empty? ? nil : payload['gps_altitud_m'].to_f.round(1)) : orig['gps_altitud_m'],
            'gps_medido_at' => payload.key?('gps_medido_at') ? (payload['gps_medido_at'].to_s.strip.empty? ? nil : payload['gps_medido_at'].to_s.strip) : orig['gps_medido_at'],
            'observaciones' => payload.key?('observaciones') ? payload['observaciones'].to_s.strip : orig['observaciones'],
            'updated_at' => now_bogota
          )
          db['compensacion_individuos'][idx] = updated
        end
        return json_res(res, 200, { ok: true, individuo: updated })
      end

      if method == 'DELETE' && subpath =~ %r{\A/compensacion/individuos/([^/]+)\z}
        ind_id = $1
        removed_keys = []
        with_db_write(is_demo, tenant_id) do |db|
          db['compensacion_individuos'].reject! do |i|
            if i['tenant_id'] == tenant_id && i['id'] == ind_id
              removed_keys << i['foto_principal_url'] if i['foto_principal_url']
              true
            else
              false
            end
          end
          db['compensacion_bitacora'].reject! do |b|
            if b['tenant_id'] == tenant_id && b['individuo_id'] == ind_id
              Array(b['fotos_urls']).each { |f| removed_keys << (f.is_a?(Hash) ? f['url'] : f) }
              true
            else
              false
            end
          end
        end
        removed_keys.compact.each { |k| release_uploaded_file(is_demo, k, tenant_id) }
        return json_res(res, 200, { ok: true })
      end

      if method == 'GET' && subpath =~ %r{\A/compensacion/individuos/([^/]+)/bitacora\z}
        ind_id = $1
        db = load_db(is_demo, tenant_id)
        ind = db['compensacion_individuos'].find { |i| i['tenant_id'] == tenant_id && i['id'] == ind_id }
        return json_res(res, 404, { ok: false, error: 'Individuo arbóreo no encontrado.' }) unless ind

        entries = db['compensacion_bitacora']
          .select { |b| b['tenant_id'] == tenant_id && b['individuo_id'] == ind_id }
          .sort_by { |b| [b['fecha_actividad'].to_s, b['created_at'].to_s] }
          .reverse

        # Serie cronológica ascendente de alturas para graficar evolución
        altura_historia = []
        altura_historia << { fecha: ind['fecha_siembra'], altura_cm: ind['altura_inicial'].to_f.round(1), origen: 'Siembra' } if ind['altura_inicial'].to_f > 0
        entries.reverse.each do |e|
          next if e['altura_registrada'].nil?
          altura_historia << { fecha: e['fecha_actividad'], altura_cm: e['altura_registrada'].to_f.round(1), origen: 'Bitácora' }
        end
        if altura_historia.size <= 1 && ind['altura_actual'].to_f > 0 && ind['altura_actual'].to_f != ind['altura_inicial'].to_f
          altura_historia << { fecha: Time.now.getlocal('-05:00').strftime('%Y-%m-%d'), altura_cm: ind['altura_actual'].to_f.round(1), origen: 'Actual' }
        end

        return json_res(res, 200, { ok: true, individuo: ind, bitacora: entries, altura_historia: altura_historia })
      end

      if method == 'POST' && subpath =~ %r{\A/compensacion/individuos/([^/]+)/bitacora\z}
        ind_id = $1
        payload = JSON.parse(req.body) rescue {}
        responsable = payload['responsable'].to_s.strip
        return json_res(res, 400, { ok: false, error: 'El nombre del responsable es obligatorio.' }) if responsable.empty?

        f_act = payload['fecha_actividad'].to_s.strip
        f_act = Time.now.getlocal('-05:00').strftime('%Y-%m-%d') if f_act.empty?
        yr = f_act =~ /\A(\d{4})-(\d{2})/ ? $1.to_i : Time.now.year
        mo = f_act =~ /\A(\d{4})-(\d{2})/ ? $2.to_i : Time.now.month

        es_rep = (payload['es_reposicion'] == true || payload['es_reposicion'].to_s.downcase == 'true')
        estado = normalize_compensacion_estado(payload['estado_fitosanitario'])
        estado = 'REPUESTO' if es_rep && %w[MUERTO SANO].include?(estado)

        altura_raw = payload['altura_registrada'].to_s.strip
        altura_val = altura_raw.empty? ? nil : [altura_raw.to_f, 0.0].max.round(1)

        fotos_guardadas = []
        Array(payload['fotos_base64']).each_with_index do |fobj, idx|
          next unless fobj.is_a?(Hash) && !fobj['base64'].to_s.empty?
          raw_fn = fobj['name'].to_s.strip
          raw_fn = "evidencia_#{idx + 1}.jpg" if raw_fn.empty?
          key = save_uploaded_file(is_demo, tenant_id, yr, mo, 'compensacion_bitacora', "#{SecureRandom.hex(3)}_#{idx + 1}_#{raw_fn}", fobj['base64'], true)
          fotos_guardadas << { 'url' => key, 'nombre' => raw_fn, 'fecha' => f_act }
        end

        created = nil
        updated_ind = nil
        with_db_write(is_demo, tenant_id) do |db|
          idx = db['compensacion_individuos'].index { |i| i['tenant_id'] == tenant_id && i['id'] == ind_id }
          return json_res(res, 404, { ok: false, error: 'Individuo arbóreo no encontrado.' }) unless idx

          created = {
            'id' => "cbit-#{SecureRandom.hex(8)}",
            'tenant_id' => tenant_id,
            'individuo_id' => ind_id,
            'fecha_actividad' => f_act,
            'responsable' => responsable,
            'estado_fitosanitario' => estado,
            'fertilizacion_aplicada' => payload['fertilizacion_aplicada'] == true,
            'fertilizacion_detalle' => payload['fertilizacion_detalle'].to_s.strip,
            'control_maleza' => payload['control_maleza'] == true,
            'control_maleza_tipo' => payload['control_maleza_tipo'].to_s.strip,
            'control_maleza_detalle' => payload['control_maleza_detalle'].to_s.strip,
            'podas' => payload['podas'] == true,
            'podas_tipo' => payload['podas_tipo'].to_s.strip,
            'podas_detalle' => payload['podas_detalle'].to_s.strip,
            'riegos' => payload['riegos'] == true,
            'riegos_detalle' => payload['riegos_detalle'].to_s.strip,
            'altura_registrada' => altura_val,
            'es_reposicion' => es_rep,
            'observaciones' => payload['observaciones'].to_s.strip,
            'fotos_urls' => fotos_guardadas,
            'created_by' => user_id,
            'created_at' => now_bogota
          }
          db['compensacion_bitacora'] << created

          orig = db['compensacion_individuos'][idx]
          updated_ind = orig.merge(
            'estado_fitosanitario' => estado,
            'altura_actual' => altura_val.nil? ? orig['altura_actual'] : altura_val,
            'estado_reposicion' => orig['estado_reposicion'] == true || es_rep || estado == 'REPUESTO',
            'updated_at' => now_bogota
          )
          db['compensacion_individuos'][idx] = updated_ind
        end
        return json_res(res, 201, { ok: true, entry: created, individuo: updated_ind })
      end

      if method == 'DELETE' && subpath =~ %r{\A/compensacion/individuos/([^/]+)/bitacora/([^/]+)\z}
        ind_id = $1
        entry_id = $2
        removed_keys = []
        with_db_write(is_demo, tenant_id) do |db|
          db['compensacion_bitacora'].reject! do |b|
            if b['tenant_id'] == tenant_id && b['individuo_id'] == ind_id && b['id'] == entry_id
              Array(b['fotos_urls']).each { |f| removed_keys << (f.is_a?(Hash) ? f['url'] : f) }
              true
            else
              false
            end
          end
        end
        removed_keys.compact.each { |k| release_uploaded_file(is_demo, k, tenant_id) }
        return json_res(res, 200, { ok: true })
      end

      json_res(res, 404, { ok: false, error: "Ruta Minero Ambiental no encontrada: #{method} #{subpath}" })
    rescue DoctorPyme::MediaOptimizer::ValidationError => val_err
      json_res(res, 400, { ok: false, error: val_err.message })
    rescue SecurityError => sec_err
      json_res(res, 403, { ok: false, error: sec_err.message })
    rescue => err
      json_res(res, 500, { ok: false, error: "Error en Minero Ambiental: #{err.message}" })
    end
  end
end
