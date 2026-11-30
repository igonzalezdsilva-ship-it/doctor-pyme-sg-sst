# ==============================================================================
# MÓDULO BACKEND: ARQUITECTURA SAAS DE 2 NIVELES (SUPER ADMIN + USUARIOS EMPRESA)
# Nivel 1: Planes, Empresas (CRUD) y Feature Flags por Módulo/Sub-opción
# Nivel 2: Usuarios internos por empresa, Roles, Credenciales y Permisos Granulares
# Persistencia atómica en DB_FILE con PBKDF2-SHA256, Anti-IDOR 403 y Sandbox Demo.
# ==============================================================================

require 'json'
require 'securerandom'
require 'openssl'
require 'time'
require 'base64'
require 'fileutils'

module SaasAdminAPI
  SAAS_MUTEX = defined?(DoctorPyme::Persistence::DB_MUTEX) ? DoctorPyme::Persistence::DB_MUTEX : Mutex.new

  SAAS_KEYS = %w[
    saas_plans
    company_modules
    saas_users
    user_permissions
  ].freeze

  # Catálogo maestro de los 5 módulos y sus sub-opciones reales en Doctor Pyme
  MODULE_CATALOG = [
    {
      module_key: 'personas',
      name: 'Personas',
      description: 'Perfil corporativo, estructura de procesos, equipos, formación, directorio de trabajadores y comités.',
      options: [
        { option_key: 'perfil_empresa', label: 'Perfil de empresa', route: '#empresas', description: 'Datos institucionales, logo, políticas y firmas.' },
        { option_key: 'procesos_cargos', label: 'Procesos y cargos (PTS)', route: '#procesos', description: 'Mapa de procesos, SIPOC, manuales de cargos y PTS.' },
        { option_key: 'herramientas_equipos', label: 'Herramientas y equipos', route: '#herramientas', description: 'Inventario de maquinaria, equipos y hojas de vida.' },
        { option_key: 'mantenimiento', label: 'Mantenimiento', route: '#mantenimiento', description: 'Plan preventivo y bitácora de intervenciones.' },
        { option_key: 'formacion', label: 'Formación y capacitaciones', route: '#capacitaciones', description: 'Cronograma de capacitaciones y asistencias.' },
        { option_key: 'directorio_trabajadores', label: 'Directorio, contratación y sociodemográfico', route: '#portal-trabajador', description: 'Expedientes, contratación, perfil sociodemográfico y firmas.' },
        { option_key: 'copasst_ccl', label: 'COPASST y CCL', route: '#copasst-ccl', description: 'Actas, miembros y seguimiento de comités.' }
      ]
    },
    {
      module_key: 'sgsst',
      name: 'SG-SST',
      description: 'Estándares mínimos Res. 0312, matriz de riesgos GTC 45, plan anual, presupuesto e incidentes ATEL.',
      options: [
        { option_key: 'estandares_minimos', label: 'Estándares mínimos (Res. 0312)', route: '#evaluacion', description: 'Autoevaluación anual y plan de mejoramiento.' },
        { option_key: 'matriz_riesgos', label: 'Matriz de riesgos (GTC 45)', route: '#matriz', description: 'Identificación de peligros, valoración y controles.' },
        { option_key: 'plan_trabajo', label: 'Plan anual de trabajo e inspecciones', route: '#plan-trabajo', description: 'Actividades programadas, metas e inspecciones.' },
        { option_key: 'presupuesto', label: 'Presupuesto SG-SST', route: '#presupuesto', description: 'Asignación y ejecución presupuestal anual.' },
        { option_key: 'registro_atel', label: 'Registro de ATEL e investigaciones', route: '#accidentes', description: 'Accidentes de trabajo, enfermedad laboral e indicadores.' }
      ]
    },
    {
      module_key: 'minero_ambiental',
      name: 'Minero Ambiental',
      description: 'PMA, reportes ANM (FBM), gestión de residuos peligrosos IDEAM (RESPEL) y compensación ambiental CAR.',
      options: [
        { option_key: 'explotacion', label: 'Explotación y PMA (FBM ANM)', route: '#minero-ambiental/explotacion', description: 'Producción mensual de arcilla, estéril y cierre anual FBM.' },
        { option_key: 'personal_minero', label: 'Personal minero y PILA', route: '#minero-ambiental/personal', description: 'Nómina minera, seguridad social PILA y ausentismo FBM.' },
        { option_key: 'contable_minero', label: 'Contable minero (Combustibles y SST)', route: '#minero-ambiental/contable', description: 'Facturas de energía, combustibles, obras y compras SST.' },
        { option_key: 'respel', label: 'RESPEL (Reportes IDEAM)', route: '#minero-ambiental/respel', description: 'Registro mensual y matriz anual de residuos peligrosos.' },
        { option_key: 'compensacion', label: 'Compensación ambiental (CAR)', route: '#minero-ambiental/compensacion', description: 'Plan 400 árboles nativos, bitácora fotográfica e informes CAR.' }
      ]
    },
    {
      module_key: 'documentos',
      name: 'Documentos',
      description: 'Gestor documental centralizado, formatos institucionales, manuales e informes ejecutivos.',
      options: [
        { option_key: 'gestion_documental', label: 'Gestión documental, formatos y manuales', route: '#documentos', description: 'Control documental, versiones y evidencias.' },
        { option_key: 'informes', label: 'Informes y reportes de cumplimiento', route: '#reportes', description: 'Reportes ejecutivos consolidados y exportación PDF.' }
      ]
    },
    {
      module_key: 'auditoria',
      name: 'Auditoría',
      description: 'Seguimiento a hallazgos, vista de auditoría externa y repositorio de cumplimiento legal.',
      options: [
        { option_key: 'vista_auditor', label: 'Seguimiento, hallazgos y vista auditor', route: '#auditoria-sst', description: 'Revisión de evidencias, hallazgos y trazabilidad.' },
        { option_key: 'repositorio_legal', label: 'Repositorio legal y normativo', route: '#repositorio-legal', description: 'Matriz legal, resoluciones y aceptación de políticas.' }
      ]
    }
  ].freeze

  DEFAULT_PLANS = [
    {
      'id' => 'plan-basico',
      'name' => 'Básico',
      'description' => 'Gestión esencial de Personas, SG-SST base y Gestor Documental para PYMES.',
      'is_custom' => false,
      'default_modules' => [
        { 'module_key' => 'personas', 'is_enabled' => true, 'sub_options_enabled' => %w[perfil_empresa directorio_trabajadores formacion] },
        { 'module_key' => 'sgsst', 'is_enabled' => true, 'sub_options_enabled' => %w[estandares_minimos matriz_riesgos plan_trabajo] },
        { 'module_key' => 'minero_ambiental', 'is_enabled' => false, 'sub_options_enabled' => [] },
        { 'module_key' => 'documentos', 'is_enabled' => true, 'sub_options_enabled' => %w[gestion_documental] },
        { 'module_key' => 'auditoria', 'is_enabled' => false, 'sub_options_enabled' => [] }
      ]
    },
    {
      'id' => 'plan-profesional',
      'name' => 'Profesional',
      'description' => 'Suite completa de Personas, SG-SST integral, Documentos y Auditoría.',
      'is_custom' => false,
      'default_modules' => [
        { 'module_key' => 'personas', 'is_enabled' => true, 'sub_options_enabled' => %w[perfil_empresa procesos_cargos herramientas_equipos mantenimiento formacion directorio_trabajadores copasst_ccl] },
        { 'module_key' => 'sgsst', 'is_enabled' => true, 'sub_options_enabled' => %w[estandares_minimos matriz_riesgos plan_trabajo presupuesto registro_atel] },
        { 'module_key' => 'minero_ambiental', 'is_enabled' => false, 'sub_options_enabled' => [] },
        { 'module_key' => 'documentos', 'is_enabled' => true, 'sub_options_enabled' => %w[gestion_documental informes] },
        { 'module_key' => 'auditoria', 'is_enabled' => true, 'sub_options_enabled' => %w[vista_auditor repositorio_legal] }
      ]
    },
    {
      'id' => 'plan-empresarial-minero',
      'name' => 'Empresarial / Minero',
      'description' => 'Acceso completo a los 5 módulos: Personas, SG-SST, Minero Ambiental (ANM/IDEAM/CAR), Documentos y Auditoría.',
      'is_custom' => false,
      'default_modules' => [
        { 'module_key' => 'personas', 'is_enabled' => true, 'sub_options_enabled' => %w[perfil_empresa procesos_cargos herramientas_equipos mantenimiento formacion directorio_trabajadores copasst_ccl] },
        { 'module_key' => 'sgsst', 'is_enabled' => true, 'sub_options_enabled' => %w[estandares_minimos matriz_riesgos plan_trabajo presupuesto registro_atel] },
        { 'module_key' => 'minero_ambiental', 'is_enabled' => true, 'sub_options_enabled' => %w[explotacion personal_minero contable_minero respel compensacion] },
        { 'module_key' => 'documentos', 'is_enabled' => true, 'sub_options_enabled' => %w[gestion_documental informes] },
        { 'module_key' => 'auditoria', 'is_enabled' => true, 'sub_options_enabled' => %w[vista_auditor repositorio_legal] }
      ]
    },
    {
      'id' => 'plan-personalizado',
      'name' => 'Personalizado',
      'description' => 'Selección flexible de módulos y sub-opciones configurada a la medida por Super Admin.',
      'is_custom' => true,
      'default_modules' => [
        { 'module_key' => 'personas', 'is_enabled' => true, 'sub_options_enabled' => %w[perfil_empresa directorio_trabajadores] },
        { 'module_key' => 'sgsst', 'is_enabled' => true, 'sub_options_enabled' => %w[estandares_minimos matriz_riesgos] },
        { 'module_key' => 'minero_ambiental', 'is_enabled' => false, 'sub_options_enabled' => [] },
        { 'module_key' => 'documentos', 'is_enabled' => true, 'sub_options_enabled' => %w[gestion_documental] },
        { 'module_key' => 'auditoria', 'is_enabled' => false, 'sub_options_enabled' => [] }
      ]
    }
  ].freeze

  ROLES = {
    'company_admin' => {
      label: 'Administrador de Empresa',
      description: 'Control total sobre usuarios, roles y todos los módulos contratados por la empresa.'
    },
    'coordinator' => {
      label: 'Coordinador / Líder de Área',
      description: 'Gestión operativa (Ver y Crear/Editar) en los módulos asignados sin administración de cuentas.'
    },
    'worker' => {
      label: 'Operativo / Trabajador',
      description: 'Acceso focalizado a directorio/portal, formación, reportes ATEL y bitácora de campo.'
    },
    'auditor' => {
      label: 'Auditor / Solo Lectura',
      description: 'Consulta en modo solo lectura de módulos, documentos y hallazgos de cumplimiento.'
    }
  }.freeze

  @@demo_store = nil

  def self.now_bogota
    Time.now.getlocal('-05:00').iso8601
  end

  def self.json_res(res, status, obj)
    res.status = status
    res['Content-Type'] = 'application/json; charset=utf-8'
    res.body = obj.to_json
  end

  def self.hash_password(plain)
    salt = SecureRandom.hex(16)
    iters = 20_000
    dk = OpenSSL::PKCS5.pbkdf2_hmac(plain.to_s, salt, iters, 32, 'sha256').unpack1('H*')
    "pbkdf2_sha256$#{iters}$#{salt}$#{dk}"
  end

  def self.secure_compare(a, b)
    a_bytes = a.to_s.bytes
    b_bytes = b.to_s.bytes
    return false unless a_bytes.length == b_bytes.length
    res = 0
    a_bytes.zip(b_bytes) { |x, y| res |= (x ^ y) }
    res == 0
  end

  def self.verify_password(plain, stored_hash)
    return false if plain.to_s.empty? || stored_hash.to_s.empty?
    if stored_hash.to_s.start_with?('pbkdf2_sha256$')
      parts = stored_hash.to_s.split('$')
      return false unless parts.length == 4
      iters = parts[1].to_i
      salt = parts[2]
      expected = parts[3]
      dk = OpenSSL::PKCS5.pbkdf2_hmac(plain.to_s, salt, iters, 32, 'sha256').unpack1('H*')
      secure_compare(dk, expected)
    else
      secure_compare(plain.to_s, stored_hash.to_s)
    end
  end

  def self.ensure_saas_collections!(db)
    SAAS_KEYS.each { |k| db[k] ||= [] }
    db['empresas'] ||= []
    db['users'] ||= []
    db['user_tenant_memberships'] ||= []

    # Sembrar los 4 planes base idempotentes
    DEFAULT_PLANS.each do |plan|
      existing = db['saas_plans'].find { |p| p['id'] == plan['id'] }
      db['saas_plans'] << Marshal.load(Marshal.dump(plan)) unless existing
    end

    # Sembrar plan_id, status y company_modules por defecto para empresas existentes
    db['empresas'].each do |emp|
      next unless emp.is_a?(Hash) && emp['id']
      if emp['plan_id'].to_s.strip.empty?
        emp['plan_id'] = (emp['has_mining_license'] == true) ? 'plan-empresarial-minero' : 'plan-profesional'
      end
      if emp['status'].to_s.strip.empty?
        acc_est = (emp.dig('acceso', 'estado') || 'ACTIVO').to_s.upcase
        emp['status'] = (acc_est == 'INACTIVO' || acc_est == 'SUSPENDIDA') ? 'SUSPENDIDA' : 'ACTIVA'
      end
      ensure_company_modules!(db, emp)
    end
    db
  end

  def self.plan_default_modules(db, plan_id)
    plan = (db['saas_plans'] || DEFAULT_PLANS).find { |p| p['id'] == plan_id } ||
           DEFAULT_PLANS.find { |p| p['id'] == 'plan-profesional' }
    Marshal.load(Marshal.dump(plan['default_modules'] || []))
  end

  def self.ensure_company_modules!(db, emp)
    cid = emp['id']
    existing = db['company_modules'].select { |m| m['company_id'] == cid }
    defaults = plan_default_modules(db, emp['plan_id'])
    # Si la empresa tiene has_mining_license == true, asegurar minero_ambiental activo al inicializar por primera vez
    if existing.empty?
      defaults.each do |dm|
        is_en = dm['is_enabled'] == true
        subs = Array(dm['sub_options_enabled'])
        if dm['module_key'] == 'minero_ambiental' && emp['has_mining_license'] == true && !is_en
          is_en = true
          subs = MODULE_CATALOG.find { |c| c[:module_key] == 'minero_ambiental' }[:options].map { |o| o[:option_key] }
        end
        db['company_modules'] << {
          'id' => "cmod-#{SecureRandom.hex(8)}",
          'company_id' => cid,
          'module_key' => dm['module_key'],
          'is_enabled' => is_en,
          'sub_options_enabled' => subs,
          'updated_at' => now_bogota
        }
      end
    else
      # Asegurar que todos los 5 module_keys existan
      MODULE_CATALOG.each do |cat|
        mk = cat[:module_key]
        next if existing.any? { |m| m['module_key'] == mk }
        dm = defaults.find { |d| d['module_key'] == mk } || { 'is_enabled' => false, 'sub_options_enabled' => [] }
        db['company_modules'] << {
          'id' => "cmod-#{SecureRandom.hex(8)}",
          'company_id' => cid,
          'module_key' => mk,
          'is_enabled' => dm['is_enabled'] == true,
          'sub_options_enabled' => Array(dm['sub_options_enabled']),
          'updated_at' => now_bogota
        }
      end
    end
  end

  def self.company_modules_for(db, company_id)
    mods = db['company_modules'].select { |m| m['company_id'] == company_id }
    MODULE_CATALOG.map do |cat|
      found = mods.find { |m| m['module_key'] == cat[:module_key] }
      valid_keys = cat[:options].map { |o| o[:option_key] }
      enabled_subs = found ? (Array(found['sub_options_enabled']) & valid_keys) : []
      is_en = found ? (found['is_enabled'] == true && !enabled_subs.empty?) : false
      {
        'id' => found ? found['id'] : nil,
        'company_id' => company_id,
        'module_key' => cat[:module_key],
        'is_enabled' => is_en,
        'sub_options_enabled' => is_en ? enabled_subs : []
      }
    end
  end

  def self.build_role_template_permissions(role, company_mods)
    role_key = normalize_role(role)
    perms = []
    worker_allowed = {
      'directorio_trabajadores' => [true, false, false],
      'formacion' => [true, false, false],
      'registro_atel' => [true, true, false],
      'compensacion' => [true, true, false]
    }

    company_mods.each do |cm|
      next unless cm['is_enabled'] == true
      mk = cm['module_key']
      Array(cm['sub_options_enabled']).each do |ok|
        case role_key
        when 'company_admin'
          cv, ce, ca = true, true, true
        when 'coordinator'
          cv = true
          ce = (ok != 'perfil_empresa')
          ca = false
        when 'worker'
          cv, ce, ca = worker_allowed[ok] || [false, false, false]
        when 'auditor'
          cv, ce, ca = true, false, false
        else
          cv, ce, ca = false, false, false
        end
        next unless cv
        perms << {
          'module_key' => mk,
          'option_key' => ok,
          'can_view' => cv,
          'can_edit' => ce,
          'can_admin' => ca
        }
      end
    end
    perms
  end

  def self.normalize_role(raw)
    s = raw.to_s.strip.downcase
    return 'super_admin' if %w[super_admin superadmin].include?(s)
    return 'company_admin' if %w[company_admin admin_pyme administrador_empresa administrador_de_empresa].include?(s)
    return 'coordinator' if %w[coordinator coordinador consultor_sst lider].include?(s)
    return 'worker' if %w[worker trabajador operativo].include?(s)
    return 'auditor' if %w[auditor solo_lectura].include?(s)
    'coordinator'
  end

  def self.is_demo_request?(req, claims)
    return true if req['X-Demo-Mode'].to_s.downcase == 'true'
    return true if claims && (claims['is_demo'] == true || claims['email'].to_s.downcase == 'demo@doctorpyme.com')
    false
  end

  def self.load_db(is_demo)
    if is_demo
      @@demo_store ||= begin
        base = File.exist?(DB_FILE) ? JSON.parse(File.read(DB_FILE)) : {}
        ensure_saas_collections!(base)
        base
      end
      return @@demo_store
    end
    db = File.exist?(DB_FILE) ? JSON.parse(File.read(DB_FILE)) : {}
    ensure_saas_collections!(db)
    db
  end

  def self.with_db_write(is_demo)
    if is_demo
      db = load_db(true)
      return yield(db)
    end
    SAAS_MUTEX.synchronize do
      db = File.exist?(DB_FILE) ? JSON.parse(File.read(DB_FILE)) : {}
      ensure_saas_collections!(db)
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

  def self.extract_claims(req)
    auth_header = req['Authorization'] || req['authorization'] || (req.query && req.query['token'])
    return nil if auth_header.nil? || auth_header.to_s.strip.empty?
    claims = TOPLEVEL_BINDING.receiver.send(:verify_jwt_token, auth_header)
    raise SecurityError, 'Token de autenticación inválido o expirado.' unless claims
    claims
  end

  def self.super_admin_claims?(claims)
    return true if claims.nil? # Retrocompatibilidad con sesión local legacy sin JWT
    email = claims['email'].to_s.strip.downcase
    rol = (claims['rol'] || claims['role'] || '').to_s.upcase
    email == 'i.gonzalez.dsilva@gmail.com' && %w[SUPER_ADMIN SUPERADMIN].include?(rol)
  end

  def self.authorize_super_admin!(claims)
    unless super_admin_claims?(claims)
      raise SecurityError, 'Acceso denegado: Esta operación es exclusiva del Super Administrador.'
    end
  end

  def self.authorize_company_admin!(claims, company_id, db)
    return true if super_admin_claims?(claims)

    role = normalize_role(claims['role'] || claims['rol'])
    unless role == 'company_admin'
      raise SecurityError, 'Acceso denegado: Se requiere rol de Administrador de Empresa.'
    end

    # Validar aislamiento multi-tenant estricto
    uid = claims['user_id'].to_s
    saas_u = (db['saas_users'] || []).find { |u| u['id'] == uid }
    if saas_u
      unless saas_u['company_id'].to_s == company_id.to_s && saas_u['is_active'] != false
        raise SecurityError, "Acceso denegado (aislamiento multi-tenant): No puedes gestionar usuarios de otra empresa."
      end
      return true
    end

    allowed = Array(claims['allowed_tenant_ids']).map(&:to_s)
    allowed << claims['tenant_id'].to_s unless claims['tenant_id'].to_s.empty?
    unless allowed.include?(company_id.to_s)
      raise SecurityError, "Acceso denegado (aislamiento multi-tenant): No tienes acceso a la empresa #{company_id}."
    end
    true
  end

  # Calcula la intersección exacta: Módulos Empresa ∩ Permisos del Usuario
  def self.compute_effective_access(db, company_id, user_id: nil, role_hint: nil, is_super_admin: false)
    emp = (db['empresas'] || []).find { |e| e['id'] == company_id }
    plan_id = emp ? (emp['plan_id'] || 'plan-profesional') : 'plan-profesional'
    plan = (db['saas_plans'] || DEFAULT_PLANS).find { |p| p['id'] == plan_id } || DEFAULT_PLANS[1]
    c_mods = emp ? company_modules_for(db, company_id) : []

    # Mapa rápido de opciones habilitadas por Super Admin para esta empresa
    company_enabled_map = {}
    c_mods.each do |cm|
      next unless cm['is_enabled'] == true
      Array(cm['sub_options_enabled']).each do |ok|
        company_enabled_map["#{cm['module_key']}:#{ok}"] = true
      end
    end

    saas_user = user_id ? (db['saas_users'] || []).find { |u| u['id'] == user_id } : nil
    eff_role = if is_super_admin
                 'super_admin'
               elsif saas_user
                 normalize_role(saas_user['role'])
               else
                 normalize_role(role_hint || 'company_admin')
               end

    effective_permissions = {}
    if is_super_admin
      # Cuando Super Admin selecciona una empresa específica, reflejamos los módulos habilitados para esa empresa
      # (y si company_id == 'todas' o nil, tiene acceso global a todos los módulos).
      if emp
        company_enabled_map.each_key do |k|
          effective_permissions[k] = { 'can_view' => true, 'can_edit' => true, 'can_admin' => true }
        end
      else
        MODULE_CATALOG.each do |cat|
          cat[:options].each do |opt|
            effective_permissions["#{cat[:module_key]}:#{opt[:option_key]}"] = { 'can_view' => true, 'can_edit' => true, 'can_admin' => true }
          end
        end
      end
    elsif saas_user
      # Intersección estricta: company_modules ∩ user_permissions del usuario
      raw_perms = (db['user_permissions'] || []).select { |p| p['user_id'] == saas_user['id'] && p['company_id'] == company_id }
      if raw_perms.empty? && eff_role == 'company_admin'
        company_enabled_map.each_key do |k|
          effective_permissions[k] = { 'can_view' => true, 'can_edit' => true, 'can_admin' => true }
        end
      else
        raw_perms.each do |p|
          key = "#{p['module_key']}:#{p['option_key']}"
          next unless company_enabled_map[key]
          next unless p['can_view'] == true
          effective_permissions[key] = {
            'can_view' => true,
            'can_edit' => p['can_edit'] == true || p['can_admin'] == true,
            'can_admin' => p['can_admin'] == true
          }
        end
      end
    else
      # Usuario legacy (ej. acceso directo por NIT/correo empresa): plantilla de su rol intersectada con company_modules
      template = build_role_template_permissions(eff_role, c_mods)
      template.each do |p|
        key = "#{p['module_key']}:#{p['option_key']}"
        next unless company_enabled_map[key]
        effective_permissions[key] = {
          'can_view' => p['can_view'],
          'can_edit' => p['can_edit'],
          'can_admin' => p['can_admin']
        }
      end
    end

    # Calcular rutas visibles resultantes
    visible_routes = ['#dashboard']
    MODULE_CATALOG.each do |cat|
      cat[:options].each do |opt|
        k = "#{cat[:module_key]}:#{opt[:option_key]}"
        visible_routes << opt[:route] if effective_permissions[k] && effective_permissions[k]['can_view']
      end
    end
    visible_routes << '#usuarios-empresa' if is_super_admin || eff_role == 'company_admin'
    if is_super_admin
      visible_routes += ['#super-admin-empresas', '#super-admins', '#repositorio-base']
    end

    {
      ok: true,
      company_id: company_id,
      company_name: emp ? (emp['razonSocial'] || emp['razon_social'] || '') : 'Todas las empresas',
      company_status: emp ? (emp['status'] || 'ACTIVA') : 'ACTIVA',
      plan: { 'id' => plan['id'], 'name' => plan['name'], 'description' => plan['description'] },
      company_modules: c_mods,
      user_role: eff_role,
      is_super_admin: is_super_admin,
      must_change_password: saas_user ? (saas_user['must_change_password'] == true) : false,
      effective_permissions: effective_permissions,
      visible_routes: visible_routes.uniq
    }
  end

  def self.serialize_user_safe(u, db, company_mods)
    enabled_set = {}
    company_mods.each do |cm|
      next unless cm['is_enabled'] == true
      Array(cm['sub_options_enabled']).each { |ok| enabled_set["#{cm['module_key']}:#{ok}"] = true }
    end

    perms = (db['user_permissions'] || [])
      .select { |p| p['user_id'] == u['id'] && p['company_id'] == u['company_id'] && enabled_set["#{p['module_key']}:#{p['option_key']}"] }
      .map do |p|
        {
          'module_key' => p['module_key'],
          'option_key' => p['option_key'],
          'can_view' => p['can_view'] == true,
          'can_edit' => p['can_edit'] == true,
          'can_admin' => p['can_admin'] == true
        }
      end

    {
      'id' => u['id'],
      'company_id' => u['company_id'],
      'full_name' => u['full_name'],
      'document_id' => u['document_id'].to_s,
      'job_title' => u['job_title'].to_s,
      'email' => u['email'],
      'role' => normalize_role(u['role']),
      'role_label' => (ROLES[normalize_role(u['role'])] || {})[:label] || u['role'],
      'must_change_password' => u['must_change_password'] == true,
      'is_active' => u['is_active'] != false,
      'created_at' => u['created_at'],
      'last_login_at' => u['last_login_at'],
      'permissions' => perms,
      'visible_options_count' => perms.count { |p| p['can_view'] }
    }
  end

  def self.save_company_logo_if_data_url(logo_val, company_id, replace_url: nil)
    return logo_val unless logo_val.to_s.start_with?('data:')
    if defined?(STORAGE_ENGINE)
      rec = STORAGE_ENGINE.store_data_url!(
        company_id: company_id,
        data_url: logo_val.to_s,
        filename: "logo_#{company_id}.webp",
        category: 'logo',
        module_name: 'saas_admin_companies',
        replace_file_id: replace_url
      )
      return rec['url']
    end
    begin
      header, b64 = logo_val.to_s.split(',', 2)
      return logo_val unless b64
      ext = header.include?('png') ? 'png' : (header.include?('webp') ? 'webp' : 'jpg')
      clean_cid = company_id.to_s.gsub(/[^a-zA-Z0-9_-]/, '')
      fname = "#{Time.now.strftime('%Y%m%d_%H%M%S')}_logo_#{clean_cid}.#{ext}"
      FileUtils.mkdir_p(UPLOADS_DIR)
      File.binwrite(File.join(UPLOADS_DIR, fname), Base64.decode64(b64))
      "/uploads/#{fname}"
    rescue
      logo_val
    end
  end

  # Autenticación de usuario creado en Nivel 2 (llamada desde /api/auth/login)
  def self.authenticate_saas_user(db, identifier, password)
    ensure_saas_collections!(db)
    id_low = identifier.to_s.strip.downcase
    return nil if id_low.empty?
    u = db['saas_users'].find { |x| x['email'].to_s.strip.downcase == id_low }
    return nil unless u
    return { error: 'Cuenta de usuario desactivada. Contacta al administrador de tu empresa.', status: 403 } if u['is_active'] == false

    emp = db['empresas'].find { |e| e['id'] == u['company_id'] }
    if emp && (emp['status'].to_s.upcase == 'SUSPENDIDA' || emp.dig('acceso', 'estado').to_s.upcase == 'INACTIVO')
      return { error: "Acceso suspendido: La empresa \"#{emp['razonSocial']}\" se encuentra suspendida en Doctor Pyme.", status: 403 }
    end

    unless verify_password(password, u['password_hash'])
      return { error: 'Contraseña incorrecta. Verifica tus credenciales o solicita restablecimiento al administrador.', status: 401 }
    end

    { user: u, empresa: emp }
  end

  # ----------------------------------------------------------------------------
  # DESPACHADOR DE RUTAS: /api/saas/...
  # ----------------------------------------------------------------------------
  def self.handle(req, res)
    subpath = req.path.sub(%r{\A(?:/sst)?/api/saas}, '')
    method = req.request_method

    begin
      claims = extract_claims(req)
      is_demo = is_demo_request?(req, claims)

      # 1. Catálogo de planes, módulos y roles
      if method == 'GET' && subpath == '/catalog'
        db = load_db(is_demo)
        return json_res(res, 200, {
          ok: true,
          plans: db['saas_plans'],
          module_catalog: MODULE_CATALOG,
          roles: ROLES
        })
      end

      # 2. Intersección de acceso efectivo (Menús Visibles = Empresa ∩ Usuario)
      if method == 'GET' && subpath == '/effective-access'
        db = load_db(is_demo)
        q_cid = (req.query && req.query['company_id']).to_s.strip
        q_uid = (req.query && req.query['user_id']).to_s.strip
        q_role = (req.query && req.query['role']).to_s.strip

        is_sa = super_admin_claims?(claims)
        target_cid = if is_sa
                       (q_cid.empty? || q_cid == 'todas') ? nil : q_cid
                     else
                       claims['tenant_id'].to_s
                     end
        target_uid = claims ? claims['user_id'].to_s : (q_uid.empty? ? nil : q_uid)
        role_hint = claims ? (claims['role'] || claims['rol']) : q_role

        eff = compute_effective_access(db, target_cid, user_id: target_uid, role_hint: role_hint, is_super_admin: is_sa)
        return json_res(res, 200, eff)
      end

      # 3. Cambio obligatorio de contraseña en primer inicio de sesión
      if method == 'POST' && subpath == '/auth/change-password'
        raise SecurityError, 'Debes iniciar sesión para cambiar tu contraseña.' unless claims
        payload = JSON.parse(req.body) rescue {}
        new_pass = payload['new_password'].to_s
        return json_res(res, 400, { ok: false, error: 'La nueva contraseña debe tener al menos 6 caracteres.' }) if new_pass.length < 6

        uid = claims['user_id'].to_s
        updated = false
        with_db_write(is_demo) do |db|
          u = db['saas_users'].find { |x| x['id'] == uid }
          if u
            u['password_hash'] = hash_password(new_pass)
            u['must_change_password'] = false
            u['updated_at'] = now_bogota
            updated = true
          end
        end
        return json_res(res, 404, { ok: false, error: 'Usuario no encontrado.' }) unless updated
        return json_res(res, 200, { ok: true, message: 'Contraseña actualizada correctamente.' })
      end

      # ========================================================================
      # NIVEL 1: SUPER ADMIN — EMPRESAS, PLANES Y FEATURE FLAGS
      # ========================================================================
      if method == 'GET' && subpath == '/admin/companies'
        authorize_super_admin!(claims)
        result = nil
        with_db_write(is_demo) do |db|
          plans_map = db['saas_plans'].each_with_object({}) { |p, h| h[p['id']] = p }
          companies = db['empresas'].map do |emp|
            mods = company_modules_for(db, emp['id'])
            plan = plans_map[emp['plan_id']] || DEFAULT_PLANS[1]
            c_users = db['saas_users'].select { |u| u['company_id'] == emp['id'] }
            {
              'id' => emp['id'],
              'name' => emp['razonSocial'] || emp['razon_social'] || emp['nombre'] || 'Sin nombre',
              'nit' => emp['nit'].to_s,
              'logo_url' => emp['logoUrl'] || emp['logo_url'] || '',
              'contact_email' => emp['email'] || emp.dig('acceso', 'correo') || '',
              'city' => emp['ciudad'].to_s,
              'sector' => emp['sector'].to_s,
              'plan_id' => emp['plan_id'],
              'plan_name' => plan['name'],
              'status' => emp['status'] || 'ACTIVA',
              'has_mining_license' => emp['has_mining_license'] == true,
              'users_count' => c_users.size,
              'active_users_count' => c_users.count { |u| u['is_active'] != false },
              'modules' => mods,
              'created_at' => emp['created_at'] || emp['fechaCreacion'] || now_bogota
            }
          end

          result = {
            ok: true,
            plans: db['saas_plans'],
            module_catalog: MODULE_CATALOG,
            companies: companies,
            kpis: {
              total_companies: companies.size,
              active_companies: companies.count { |c| c['status'] == 'ACTIVA' },
              suspended_companies: companies.count { |c| c['status'] == 'SUSPENDIDA' },
              total_saas_users: db['saas_users'].size,
              by_plan: db['saas_plans'].map { |p| { plan_id: p['id'], name: p['name'], count: companies.count { |c| c['plan_id'] == p['id'] } } }
            }
          }
        end
        return json_res(res, 200, result)
      end

      if method == 'POST' && subpath == '/admin/companies'
        authorize_super_admin!(claims)
        payload = JSON.parse(req.body) rescue {}
        name = (payload['name'] || payload['razonSocial']).to_s.strip
        nit = payload['nit'].to_s.strip
        return json_res(res, 400, { ok: false, error: 'La razón social y el NIT son obligatorios.' }) if name.empty? || nit.empty?

        plan_id = payload['plan_id'].to_s.strip
        plan_id = 'plan-profesional' if plan_id.empty?
        status = payload['status'].to_s.upcase == 'SUSPENDIDA' ? 'SUSPENDIDA' : 'ACTIVA'
        contact_email = payload['contact_email'].to_s.strip.downcase
        initial_admin = payload['initial_admin'].is_a?(Hash) ? payload['initial_admin'] : nil

        created_company = nil
        created_admin = nil

        with_db_write(is_demo) do |db|
          dup_nit = db['empresas'].any? { |e| e['nit'].to_s.gsub(/[^0-9]/, '') == nit.gsub(/[^0-9]/, '') && !nit.gsub(/[^0-9]/, '').empty? }
          return json_res(res, 409, { ok: false, error: "Ya existe una empresa registrada con el NIT #{nit}." }) if dup_nit

          if initial_admin && !initial_admin['email'].to_s.strip.empty?
            adm_email = initial_admin['email'].to_s.strip.downcase
            dup_email = db['saas_users'].any? { |u| u['email'].to_s.strip.downcase == adm_email }
            return json_res(res, 409, { ok: false, error: "El correo/usuario #{adm_email} ya está registrado en la plataforma." }) if dup_email
            if initial_admin['password'].to_s.length < 6
              return json_res(res, 400, { ok: false, error: 'La contraseña inicial del administrador debe tener al menos 6 caracteres.' })
            end
          end

          cid = "emp-#{(Time.now.to_f * 1000).to_i}"
          saved_logo = save_company_logo_if_data_url(payload['logo_url'], cid)

          mods_in = payload['modules'].is_a?(Array) && !payload['modules'].empty? ? payload['modules'] : plan_default_modules(db, plan_id)
          minero_mod = mods_in.find { |m| m['module_key'] == 'minero_ambiental' }
          has_mining = minero_mod ? (minero_mod['is_enabled'] == true && !Array(minero_mod['sub_options_enabled']).empty?) : false

          adm_email_clean = initial_admin ? initial_admin['email'].to_s.strip.downcase : ''
          adm_pass_clean = initial_admin ? initial_admin['password'].to_s : ''

          new_emp = {
            'id' => cid,
            'razonSocial' => name,
            'nit' => nit,
            'email' => contact_email.empty? ? adm_email_clean : contact_email,
            'ciudad' => payload['city'].to_s.strip,
            'sector' => payload['sector'].to_s.strip,
            'claseRiesgo' => payload['claseRiesgo'].to_s.empty? ? 'III' : payload['claseRiesgo'].to_s,
            'trabajadores' => [payload['trabajadores'].to_i, 1].max,
            'logoUrl' => saved_logo.to_s,
            'plan_id' => plan_id,
            'status' => status,
            'has_mining_license' => has_mining,
            'representanteLegal' => initial_admin ? initial_admin['full_name'].to_s.strip : '',
            'acceso' => {
              'usuario' => adm_email_clean.empty? ? nit : adm_email_clean,
              'correo' => contact_email.empty? ? adm_email_clean : contact_email,
              'password' => adm_pass_clean.empty? ? 'pyme2026' : adm_pass_clean,
              'estado' => status == 'SUSPENDIDA' ? 'INACTIVO' : 'ACTIVO'
            },
            'created_at' => now_bogota
          }
          db['empresas'] << new_emp

          # Guardar company_modules
          MODULE_CATALOG.each do |cat|
            mk = cat[:module_key]
            m_in = mods_in.find { |x| x['module_key'] == mk } || {}
            valid_keys = cat[:options].map { |o| o[:option_key] }
            subs = Array(m_in['sub_options_enabled']) & valid_keys
            is_en = (m_in['is_enabled'] == true) && !subs.empty?
            db['company_modules'] << {
              'id' => "cmod-#{SecureRandom.hex(8)}",
              'company_id' => cid,
              'module_key' => mk,
              'is_enabled' => is_en,
              'sub_options_enabled' => is_en ? subs : [],
              'updated_at' => now_bogota
            }
          end

          # Crear Usuario Administrador Inicial si se suministró
          if initial_admin && !adm_email_clean.empty?
            uid = "susr-#{SecureRandom.hex(8)}"
            new_u = {
              'id' => uid,
              'company_id' => cid,
              'full_name' => initial_admin['full_name'].to_s.strip.empty? ? "Administrador #{name}" : initial_admin['full_name'].to_s.strip,
              'document_id' => initial_admin['document_id'].to_s.strip,
              'job_title' => initial_admin['job_title'].to_s.strip.empty? ? 'Administrador de Empresa' : initial_admin['job_title'].to_s.strip,
              'email' => adm_email_clean,
              'password_hash' => hash_password(adm_pass_clean),
              'role' => 'company_admin',
              'must_change_password' => initial_admin['must_change_password'] == true,
              'is_active' => true,
              'created_at' => now_bogota,
              'updated_at' => now_bogota
            }
            db['saas_users'] << new_u

            c_mods = company_modules_for(db, cid)
            build_role_template_permissions('company_admin', c_mods).each do |p|
              db['user_permissions'] << p.merge('id' => "uperm-#{SecureRandom.hex(8)}", 'user_id' => uid, 'company_id' => cid)
            end

            db['user_tenant_memberships'] << {
              'user_id' => uid, 'tenant_id' => cid, 'rol' => 'ADMIN_PYME', 'activo' => true, 'is_active' => true
            }
            created_admin = serialize_user_safe(new_u, db, c_mods)
          end

          created_company = new_emp
        end

        return json_res(res, 201, { ok: true, company: created_company, initial_admin: created_admin })
      end

      if method == 'PUT' && subpath =~ %r{\A/admin/companies/([^/]+)\z}
        authorize_super_admin!(claims)
        cid = $1
        payload = JSON.parse(req.body) rescue {}
        updated_emp = nil

        with_db_write(is_demo) do |db|
          emp = db['empresas'].find { |e| e['id'] == cid }
          return json_res(res, 404, { ok: false, error: 'Empresa no encontrada.' }) unless emp

          emp['razonSocial'] = payload['name'].to_s.strip unless payload['name'].to_s.strip.empty?
          emp['nit'] = payload['nit'].to_s.strip unless payload['nit'].to_s.strip.empty?
          emp['email'] = payload['contact_email'].to_s.strip.downcase if payload.key?('contact_email')
          emp['ciudad'] = payload['city'].to_s.strip if payload.key?('city')
          emp['sector'] = payload['sector'].to_s.strip if payload.key?('sector')
          if payload.key?('logo_url')
            old_logo = emp['logoUrl'] || emp['logo_url']
            new_logo = save_company_logo_if_data_url(payload['logo_url'], cid, replace_url: old_logo).to_s
            if new_logo.empty? && old_logo && !old_logo.to_s.empty? && defined?(STORAGE_ENGINE)
              STORAGE_ENGINE.release_file!(old_logo, company_id: cid)
            end
            emp['logoUrl'] = new_logo
            emp['logo_url'] = new_logo
          end

          if payload.key?('status')
            st = payload['status'].to_s.upcase == 'SUSPENDIDA' ? 'SUSPENDIDA' : 'ACTIVA'
            emp['status'] = st
            emp['acceso'] ||= {}
            emp['acceso']['estado'] = (st == 'SUSPENDIDA') ? 'INACTIVO' : 'ACTIVO'
          end

          if payload.key?('plan_id') && !payload['plan_id'].to_s.strip.empty?
            emp['plan_id'] = payload['plan_id'].to_s.strip
            if payload['apply_plan_defaults'] == true
              mods_def = plan_default_modules(db, emp['plan_id'])
              db['company_modules'].reject! { |m| m['company_id'] == cid }
              mods_def.each do |dm|
                db['company_modules'] << {
                  'id' => "cmod-#{SecureRandom.hex(8)}",
                  'company_id' => cid,
                  'module_key' => dm['module_key'],
                  'is_enabled' => dm['is_enabled'] == true,
                  'sub_options_enabled' => Array(dm['sub_options_enabled']),
                  'updated_at' => now_bogota
                }
              end
              min_m = mods_def.find { |m| m['module_key'] == 'minero_ambiental' }
              emp['has_mining_license'] = min_m ? (min_m['is_enabled'] == true && !Array(min_m['sub_options_enabled']).empty?) : false
            end
          end

          updated_emp = emp
        end
        return json_res(res, 200, { ok: true, company: updated_emp })
      end

      if method == 'PUT' && subpath =~ %r{\A/admin/companies/([^/]+)/modules\z}
        authorize_super_admin!(claims)
        cid = $1
        payload = JSON.parse(req.body) rescue {}
        mods_in = Array(payload['modules'])
        saved_mods = nil

        with_db_write(is_demo) do |db|
          emp = db['empresas'].find { |e| e['id'] == cid }
          return json_res(res, 404, { ok: false, error: 'Empresa no encontrada.' }) unless emp

          emp['plan_id'] = payload['plan_id'].to_s.strip unless payload['plan_id'].to_s.strip.empty?
          db['company_modules'].reject! { |m| m['company_id'] == cid }

          MODULE_CATALOG.each do |cat|
            mk = cat[:module_key]
            m_in = mods_in.find { |x| x['module_key'] == mk } || {}
            valid_keys = cat[:options].map { |o| o[:option_key] }
            subs = Array(m_in['sub_options_enabled']) & valid_keys
            is_en = (m_in['is_enabled'] == true) && !subs.empty?
            db['company_modules'] << {
              'id' => "cmod-#{SecureRandom.hex(8)}",
              'company_id' => cid,
              'module_key' => mk,
              'is_enabled' => is_en,
              'sub_options_enabled' => is_en ? subs : [],
              'updated_at' => now_bogota
            }
          end

          saved_mods = company_modules_for(db, cid)
          minero_m = saved_mods.find { |m| m['module_key'] == 'minero_ambiental' }
          emp['has_mining_license'] = minero_m ? (minero_m['is_enabled'] == true) : false
        end

        return json_res(res, 200, { ok: true, company_id: cid, modules: saved_mods })
      end

      # ========================================================================
      # NIVEL 2: MÓDULO DE USUARIOS, ROLES Y PERMISOS POR EMPRESA
      # ========================================================================
      if method == 'GET' && subpath =~ %r{\A/companies/([^/]+)/users\z}
        cid = $1
        db = load_db(is_demo)
        authorize_company_admin!(claims, cid, db)
        emp = db['empresas'].find { |e| e['id'] == cid }
        return json_res(res, 404, { ok: false, error: 'Empresa no encontrada.' }) unless emp

        c_mods = company_modules_for(db, cid)
        plan = db['saas_plans'].find { |p| p['id'] == emp['plan_id'] } || DEFAULT_PLANS[1]

        # Solo devolver catálogo filtrado estrictamente a los módulos/sub-opciones habilitados para la empresa
        enabled_catalog = MODULE_CATALOG.map do |cat|
          cm = c_mods.find { |m| m['module_key'] == cat[:module_key] }
          next unless cm && cm['is_enabled'] == true
          allowed_subs = Array(cm['sub_options_enabled'])
          opts = cat[:options].select { |o| allowed_subs.include?(o[:option_key]) }
          next if opts.empty?
          cat.merge(options: opts)
        end.compact

        users = db['saas_users']
          .select { |u| u['company_id'] == cid }
          .sort_by { |u| u['full_name'].to_s.downcase }
          .map { |u| serialize_user_safe(u, db, c_mods) }

        role_templates = ROLES.keys.each_with_object({}) do |rk, h|
          h[rk] = build_role_template_permissions(rk, c_mods)
        end

        return json_res(res, 200, {
          ok: true,
          company: {
            'id' => emp['id'],
            'name' => emp['razonSocial'] || emp['razon_social'],
            'nit' => emp['nit'].to_s,
            'status' => emp['status'] || 'ACTIVA',
            'plan_id' => emp['plan_id'],
            'plan_name' => plan['name']
          },
          enabled_catalog: enabled_catalog,
          roles: ROLES,
          role_templates: role_templates,
          users: users
        })
      end

      if method == 'POST' && subpath =~ %r{\A/companies/([^/]+)/users\z}
        cid = $1
        payload = JSON.parse(req.body) rescue {}
        full_name = payload['full_name'].to_s.strip
        email = payload['email'].to_s.strip.downcase
        password = payload['password'].to_s
        return json_res(res, 400, { ok: false, error: 'Nombre completo y correo/usuario son obligatorios.' }) if full_name.empty? || email.empty?
        return json_res(res, 400, { ok: false, error: 'La contraseña inicial debe tener al menos 6 caracteres.' }) if password.length < 6

        role = normalize_role(payload['role'])
        role = 'coordinator' if role == 'super_admin' # Imposible crear Super Admin desde nivel empresa

        created = nil
        with_db_write(is_demo) do |db|
          authorize_company_admin!(claims, cid, db)
          emp = db['empresas'].find { |e| e['id'] == cid }
          return json_res(res, 404, { ok: false, error: 'Empresa no encontrada.' }) unless emp

          dup = db['saas_users'].any? { |u| u['email'].to_s.strip.downcase == email }
          return json_res(res, 409, { ok: false, error: "El correo o usuario #{email} ya está registrado." }) if dup

          uid = "susr-#{SecureRandom.hex(8)}"
          new_u = {
            'id' => uid,
            'company_id' => cid,
            'full_name' => full_name,
            'document_id' => payload['document_id'].to_s.strip,
            'job_title' => payload['job_title'].to_s.strip,
            'email' => email,
            'password_hash' => hash_password(password),
            'role' => role,
            'must_change_password' => payload['must_change_password'] == true,
            'is_active' => payload['is_active'] != false,
            'created_at' => now_bogota,
            'updated_at' => now_bogota
          }
          db['saas_users'] << new_u

          c_mods = company_modules_for(db, cid)
          enabled_set = {}
          c_mods.each { |cm| Array(cm['sub_options_enabled']).each { |ok| enabled_set["#{cm['module_key']}:#{ok}"] = true } if cm['is_enabled'] }

          perms_in = payload['permissions'].is_a?(Array) ? payload['permissions'] : build_role_template_permissions(role, c_mods)
          perms_in.each do |p|
            mk = p['module_key'].to_s
            ok = p['option_key'].to_s
            next unless enabled_set["#{mk}:#{ok}"]
            ca = p['can_admin'] == true
            ce = (p['can_edit'] == true) || ca
            cv = (p['can_view'] == true) || ce
            next unless cv
            db['user_permissions'] << {
              'id' => "uperm-#{SecureRandom.hex(8)}",
              'user_id' => uid,
              'company_id' => cid,
              'module_key' => mk,
              'option_key' => ok,
              'can_view' => true,
              'can_edit' => ce,
              'can_admin' => ca
            }
          end

          db['user_tenant_memberships'] << {
            'user_id' => uid, 'tenant_id' => cid,
            'rol' => (role == 'company_admin' ? 'ADMIN_PYME' : role.upcase),
            'activo' => new_u['is_active'], 'is_active' => new_u['is_active']
          }
          created = serialize_user_safe(new_u, db, c_mods)
        end
        return json_res(res, 201, { ok: true, user: created })
      end

      if method == 'PUT' && subpath =~ %r{\A/companies/([^/]+)/users/([^/]+)\z}
        cid = $1
        uid = $2
        payload = JSON.parse(req.body) rescue {}
        updated = nil

        with_db_write(is_demo) do |db|
          authorize_company_admin!(claims, cid, db)
          u = db['saas_users'].find { |x| x['id'] == uid && x['company_id'] == cid }
          return json_res(res, 404, { ok: false, error: 'Usuario no encontrado en esta empresa.' }) unless u

          if payload.key?('email')
            new_email = payload['email'].to_s.strip.downcase
            return json_res(res, 400, { ok: false, error: 'El correo/usuario no puede quedar vacío.' }) if new_email.empty?
            if new_email != u['email'].to_s.downcase
              dup = db['saas_users'].any? { |x| x['id'] != uid && x['email'].to_s.strip.downcase == new_email }
              return json_res(res, 409, { ok: false, error: "El correo/usuario #{new_email} ya está en uso." }) if dup
              u['email'] = new_email
            end
          end

          u['full_name'] = payload['full_name'].to_s.strip unless payload['full_name'].to_s.strip.empty?
          u['document_id'] = payload['document_id'].to_s.strip if payload.key?('document_id')
          u['job_title'] = payload['job_title'].to_s.strip if payload.key?('job_title')
          if payload.key?('role')
            nr = normalize_role(payload['role'])
            u['role'] = nr unless nr == 'super_admin'
          end
          u['is_active'] = (payload['is_active'] == true) if payload.key?('is_active')
          u['must_change_password'] = (payload['must_change_password'] == true) if payload.key?('must_change_password')
          u['updated_at'] = now_bogota

          if payload['password'].to_s.length >= 6
            u['password_hash'] = hash_password(payload['password'].to_s)
          end

          c_mods = company_modules_for(db, cid)
          updated = serialize_user_safe(u, db, c_mods)
        end
        return json_res(res, 200, { ok: true, user: updated })
      end

      if method == 'PUT' && subpath =~ %r{\A/companies/([^/]+)/users/([^/]+)/permissions\z}
        cid = $1
        uid = $2
        payload = JSON.parse(req.body) rescue {}
        updated = nil

        with_db_write(is_demo) do |db|
          authorize_company_admin!(claims, cid, db)
          u = db['saas_users'].find { |x| x['id'] == uid && x['company_id'] == cid }
          return json_res(res, 404, { ok: false, error: 'Usuario no encontrado en esta empresa.' }) unless u

          c_mods = company_modules_for(db, cid)
          enabled_set = {}
          c_mods.each { |cm| Array(cm['sub_options_enabled']).each { |ok| enabled_set["#{cm['module_key']}:#{ok}"] = true } if cm['is_enabled'] }

          db['user_permissions'].reject! { |p| p['user_id'] == uid && p['company_id'] == cid }
          Array(payload['permissions']).each do |p|
            mk = p['module_key'].to_s
            ok = p['option_key'].to_s
            # Regla de seguridad: nunca otorgar permisos sobre módulos deshabilitados a la empresa
            next unless enabled_set["#{mk}:#{ok}"]
            ca = p['can_admin'] == true
            ce = (p['can_edit'] == true) || ca
            cv = (p['can_view'] == true) || ce
            next unless cv
            db['user_permissions'] << {
              'id' => "uperm-#{SecureRandom.hex(8)}",
              'user_id' => uid,
              'company_id' => cid,
              'module_key' => mk,
              'option_key' => ok,
              'can_view' => true,
              'can_edit' => ce,
              'can_admin' => ca
            }
          end
          u['updated_at'] = now_bogota
          updated = serialize_user_safe(u, db, c_mods)
        end
        return json_res(res, 200, { ok: true, user: updated })
      end

      if method == 'POST' && subpath =~ %r{\A/companies/([^/]+)/users/([^/]+)/reset-password\z}
        cid = $1
        uid = $2
        payload = JSON.parse(req.body) rescue {}
        new_pass = payload['new_password'].to_s
        new_pass = "DP#{SecureRandom.hex(3).upcase}*" if new_pass.empty?
        return json_res(res, 400, { ok: false, error: 'La contraseña debe tener al menos 6 caracteres.' }) if new_pass.length < 6

        with_db_write(is_demo) do |db|
          authorize_company_admin!(claims, cid, db)
          u = db['saas_users'].find { |x| x['id'] == uid && x['company_id'] == cid }
          return json_res(res, 404, { ok: false, error: 'Usuario no encontrado en esta empresa.' }) unless u
          u['password_hash'] = hash_password(new_pass)
          u['must_change_password'] = payload.key?('must_change_password') ? (payload['must_change_password'] == true) : true
          u['updated_at'] = now_bogota
        end
        return json_res(res, 200, { ok: true, temporary_password: new_pass, message: 'Contraseña restablecida correctamente.' })
      end

      if method == 'POST' && subpath =~ %r{\A/companies/([^/]+)/users/([^/]+)/toggle-status\z}
        cid = $1
        uid = $2
        new_state = nil
        with_db_write(is_demo) do |db|
          authorize_company_admin!(claims, cid, db)
          u = db['saas_users'].find { |x| x['id'] == uid && x['company_id'] == cid }
          return json_res(res, 404, { ok: false, error: 'Usuario no encontrado en esta empresa.' }) unless u
          u['is_active'] = !(u['is_active'] != false)
          u['updated_at'] = now_bogota
          new_state = u['is_active']
        end
        return json_res(res, 200, { ok: true, is_active: new_state })
      end

      if method == 'DELETE' && subpath =~ %r{\A/companies/([^/]+)/users/([^/]+)\z}
        cid = $1
        uid = $2
        if claims && claims['user_id'].to_s == uid
          return json_res(res, 400, { ok: false, error: 'No puedes eliminar tu propia cuenta activa.' })
        end
        with_db_write(is_demo) do |db|
          authorize_company_admin!(claims, cid, db)
          db['saas_users'].reject! { |x| x['id'] == uid && x['company_id'] == cid }
          db['user_permissions'].reject! { |p| p['user_id'] == uid && p['company_id'] == cid }
          db['user_tenant_memberships'].reject! { |m| m['user_id'] == uid && m['tenant_id'] == cid }
        end
        return json_res(res, 200, { ok: true })
      end

      json_res(res, 404, { ok: false, error: "Ruta SaaS no encontrada: #{method} #{subpath}" })
    rescue SecurityError => sec_err
      json_res(res, 403, { ok: false, error: sec_err.message })
    rescue => err
      json_res(res, 500, { ok: false, error: "Error en administración SaaS: #{err.message}" })
    end
  end
end
