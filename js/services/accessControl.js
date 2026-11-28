// =============================================================================
// MOTOR DE CONTROL DE ACCESO DINÁMICO Y ROUTE GUARDS — DOCTOR PYME SAAS
// Calcula y cachea la intersección en tiempo real:
// Menús Visibles = (Módulos habilitados por Super Admin) ∩ (Permisos del Usuario)
// =============================================================================
import { auth } from '../auth.js';
import { store } from '../store.js';

export const MODULE_CATALOG = [
  {
    module_key: 'personas',
    name: 'Personas',
    description: 'Perfil corporativo, estructura de procesos, equipos, formación, directorio de trabajadores y comités.',
    options: [
      { option_key: 'perfil_empresa', label: 'Perfil de empresa', route: '#empresas' },
      { option_key: 'procesos_cargos', label: 'Procesos y cargos (PTS)', route: '#procesos' },
      { option_key: 'herramientas_equipos', label: 'Herramientas y equipos', route: '#herramientas' },
      { option_key: 'mantenimiento', label: 'Mantenimiento', route: '#mantenimiento' },
      { option_key: 'formacion', label: 'Formación y capacitaciones', route: '#capacitaciones' },
      { option_key: 'directorio_trabajadores', label: 'Directorio, contratación y sociodemográfico', route: '#portal-trabajador' },
      { option_key: 'copasst_ccl', label: 'COPASST y CCL', route: '#copasst-ccl' }
    ]
  },
  {
    module_key: 'sgsst',
    name: 'SG-SST',
    description: 'Estándares mínimos Res. 0312, matriz de riesgos GTC 45, plan anual, presupuesto e incidentes ATEL.',
    options: [
      { option_key: 'estandares_minimos', label: 'Estándares mínimos (Res. 0312)', route: '#evaluacion' },
      { option_key: 'matriz_riesgos', label: 'Matriz de riesgos (GTC 45)', route: '#matriz' },
      { option_key: 'plan_trabajo', label: 'Plan anual de trabajo e inspecciones', route: '#plan-trabajo' },
      { option_key: 'presupuesto', label: 'Presupuesto SG-SST', route: '#presupuesto' },
      { option_key: 'registro_atel', label: 'Registro de ATEL e investigaciones', route: '#accidentes' }
    ]
  },
  {
    module_key: 'minero_ambiental',
    name: 'Minero Ambiental',
    description: 'PMA, reportes ANM (FBM), gestión RESPEL (IDEAM) y compensación ambiental CAR.',
    options: [
      { option_key: 'explotacion', label: 'Explotación y PMA (FBM ANM)', route: '#minero-ambiental/explotacion' },
      { option_key: 'personal_minero', label: 'Personal minero y PILA', route: '#minero-ambiental/personal' },
      { option_key: 'contable_minero', label: 'Contable minero (Combustibles y SST)', route: '#minero-ambiental/contable' },
      { option_key: 'respel', label: 'RESPEL (Reportes IDEAM)', route: '#minero-ambiental/respel' },
      { option_key: 'compensacion', label: 'Compensación ambiental (CAR)', route: '#minero-ambiental/compensacion' }
    ]
  },
  {
    module_key: 'documentos',
    name: 'Documentos',
    description: 'Gestor documental centralizado, formatos institucionales, manuales e informes ejecutivos.',
    options: [
      { option_key: 'gestion_documental', label: 'Gestión documental, formatos y manuales', route: '#documentos' },
      { option_key: 'informes', label: 'Informes y reportes de cumplimiento', route: '#reportes' }
    ]
  },
  {
    module_key: 'auditoria',
    name: 'Auditoría',
    description: 'Seguimiento a hallazgos, vista de auditoría externa y repositorio de cumplimiento legal.',
    options: [
      { option_key: 'vista_auditor', label: 'Seguimiento, hallazgos y vista auditor', route: '#auditoria-sst' },
      { option_key: 'repositorio_legal', label: 'Repositorio legal y normativo', route: '#repositorio-legal' }
    ]
  }
];

export const ROUTE_TO_OPTION = {
  '#empresas': { module_key: 'personas', option_key: 'perfil_empresa', module_name: 'Personas', option_label: 'Perfil de empresa' },
  '#procesos': { module_key: 'personas', option_key: 'procesos_cargos', module_name: 'Personas', option_label: 'Procesos y cargos (PTS)' },
  '#herramientas': { module_key: 'personas', option_key: 'herramientas_equipos', module_name: 'Personas', option_label: 'Herramientas y equipos' },
  '#mantenimiento': { module_key: 'personas', option_key: 'mantenimiento', module_name: 'Personas', option_label: 'Mantenimiento' },
  '#capacitaciones': { module_key: 'personas', option_key: 'formacion', module_name: 'Personas', option_label: 'Formación y capacitaciones' },
  '#portal-trabajador': { module_key: 'personas', option_key: 'directorio_trabajadores', module_name: 'Personas', option_label: 'Trabajadores y firmas' },
  '#copasst-ccl': { module_key: 'personas', option_key: 'copasst_ccl', module_name: 'Personas', option_label: 'COPASST y CCL' },
  '#sst/copasst-ccl': { module_key: 'personas', option_key: 'copasst_ccl', module_name: 'Personas', option_label: 'COPASST y CCL' },
  '#evaluacion': { module_key: 'sgsst', option_key: 'estandares_minimos', module_name: 'SG-SST', option_label: 'Estándares mínimos' },
  '#matriz': { module_key: 'sgsst', option_key: 'matriz_riesgos', module_name: 'SG-SST', option_label: 'Matriz de riesgos' },
  '#plan-trabajo': { module_key: 'sgsst', option_key: 'plan_trabajo', module_name: 'SG-SST', option_label: 'Plan anual de trabajo' },
  '#presupuesto': { module_key: 'sgsst', option_key: 'presupuesto', module_name: 'SG-SST', option_label: 'Presupuesto SG-SST' },
  '#accidentes': { module_key: 'sgsst', option_key: 'registro_atel', module_name: 'SG-SST', option_label: 'Registro de ATEL' },
  '#minero-ambiental': { module_key: 'minero_ambiental', option_key: 'explotacion', module_name: 'Minero Ambiental', option_label: 'Explotación' },
  '#minero-ambiental/explotacion': { module_key: 'minero_ambiental', option_key: 'explotacion', module_name: 'Minero Ambiental', option_label: 'Explotación' },
  '#minero-ambiental/personal': { module_key: 'minero_ambiental', option_key: 'personal_minero', module_name: 'Minero Ambiental', option_label: 'Personal minero' },
  '#minero-ambiental/contable': { module_key: 'minero_ambiental', option_key: 'contable_minero', module_name: 'Minero Ambiental', option_label: 'Contable minero' },
  '#minero-ambiental/respel': { module_key: 'minero_ambiental', option_key: 'respel', module_name: 'Minero Ambiental', option_label: 'RESPEL' },
  '#minero-ambiental/compensacion': { module_key: 'minero_ambiental', option_key: 'compensacion', module_name: 'Minero Ambiental', option_label: 'Compensación' },
  '#documentos': { module_key: 'documentos', option_key: 'gestion_documental', module_name: 'Documentos', option_label: 'Gestión documental' },
  '#reportes': { module_key: 'documentos', option_key: 'informes', module_name: 'Documentos', option_label: 'Informes' },
  '#auditoria-sst': { module_key: 'auditoria', option_key: 'vista_auditor', module_name: 'Auditoría', option_label: 'Vista auditor' },
  '#repositorio-legal': { module_key: 'auditoria', option_key: 'repositorio_legal', module_name: 'Auditoría', option_label: 'Repositorio legal' },
  '#admin/legal-compliance-repository': { module_key: 'auditoria', option_key: 'repositorio_legal', module_name: 'Auditoría', option_label: 'Repositorio legal' }
};

export const ROLE_META = {
  super_admin: { label: 'Super Administrador', tone: 'info' },
  company_admin: { label: 'Administrador de Empresa', tone: 'ok' },
  coordinator: { label: 'Coordinador / Líder de Área', tone: 'info' },
  worker: { label: 'Operativo / Trabajador', tone: 'neutral' },
  auditor: { label: 'Auditor / Solo Lectura', tone: 'warn' }
};

let cachedAccess = null;
let cachedKey = null;
let inflightPromise = null;

function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function getSaasApiBase() {
  const path = window.location?.pathname || '';
  return path.startsWith('/sst') ? '/sst/api/saas' : '/api/saas';
}

export function getSaasHeaders(extra = {}) {
  const base = auth.getAuthHeaders ? auth.getAuthHeaders(extra) : { ...extra };
  if (auth.isDemo && auth.isDemo()) base['X-Demo-Mode'] = 'true';
  return base;
}

export async function saasFetch(subpath, opts = {}) {
  const headers = getSaasHeaders(opts.headers || {});
  if (opts.body && typeof opts.body === 'object' && !(opts.body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(opts.body);
  }
  const resp = await fetch(`${getSaasApiBase()}${subpath}`, { ...opts, headers });
  const data = await resp.json().catch(() => ({ ok: false, error: `Error HTTP ${resp.status}` }));
  if (!resp.ok || data.ok === false) {
    throw new Error(data.error || `Error HTTP ${resp.status}`);
  }
  return data;
}

function getCacheIdentity(companyId) {
  const u = auth.getUser ? auth.getUser() : null;
  const uid = u?.user_id || u?.id || u?.email || 'anon';
  const cid = companyId || (store.getEmpresaActivaId ? store.getEmpresaActivaId() : 'todas') || 'todas';
  return `${uid}::${cid}`;
}

export function seedEffectiveAccessFromLogin(accessObj) {
  if (!accessObj || !accessObj.ok) return;
  cachedAccess = accessObj;
  cachedKey = getCacheIdentity(accessObj.company_id || 'todas');
  try {
    sessionStorage.setItem('DP_EFFECTIVE_ACCESS', JSON.stringify({ key: cachedKey, data: accessObj }));
  } catch { /* ignore */ }
}

export function invalidateAccessCache() {
  cachedAccess = null;
  cachedKey = null;
  inflightPromise = null;
  try {
    sessionStorage.removeItem('DP_EFFECTIVE_ACCESS');
  } catch { /* ignore */ }
}

export function getEffectiveAccess() {
  const targetKey = getCacheIdentity();
  if (cachedAccess && cachedKey === targetKey) return cachedAccess;
  try {
    const raw = sessionStorage.getItem('DP_EFFECTIVE_ACCESS');
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.key === targetKey && parsed.data) {
        cachedAccess = parsed.data;
        cachedKey = targetKey;
        return cachedAccess;
      }
    }
  } catch { /* ignore */ }
  return cachedAccess;
}

export async function loadEffectiveAccess(explicitCompanyId = null, force = false) {
  if (!auth.isAuthenticated()) return null;
  const cid = explicitCompanyId !== null
    ? explicitCompanyId
    : (store.getEmpresaActivaId ? store.getEmpresaActivaId() : 'todas');
  const key = getCacheIdentity(cid);

  if (!force && cachedAccess && cachedKey === key) {
    return cachedAccess;
  }
  if (!force && inflightPromise && inflightPromise.key === key) {
    return inflightPromise.promise;
  }

  const u = auth.getUser ? auth.getUser() : null;
  const q = new URLSearchParams();
  if (cid && cid !== 'todas') q.set('company_id', cid);
  if (u?.user_id || u?.id) q.set('user_id', u.user_id || u.id);
  if (u?.role || u?.rol_rls) q.set('role', u.role || u.rol_rls);

  const p = saasFetch(`/effective-access?${q.toString()}`)
    .then((data) => {
      cachedAccess = data;
      cachedKey = key;
      try {
        sessionStorage.setItem('DP_EFFECTIVE_ACCESS', JSON.stringify({ key, data }));
      } catch { /* ignore */ }
      if (typeof window.shellSyncDynamicNav === 'function') {
        window.shellSyncDynamicNav();
      }
      return data;
    })
    .catch((err) => {
      console.warn('[AccessControl] Error cargando permisos efectivos:', err.message);
      return cachedAccess;
    })
    .finally(() => {
      if (inflightPromise && inflightPromise.key === key) inflightPromise = null;
    });

  inflightPromise = { key, promise: p };
  return p;
}

export function canManageCompanyUsers() {
  if (auth.isSuperAdmin()) return true;
  const u = auth.getUser ? auth.getUser() : null;
  const role = String(u?.role || u?.rol_rls || '').toLowerCase();
  return role === 'company_admin' || role === 'admin_pyme' || (auth.isCompanyAdmin && auth.isCompanyAdmin());
}

export function isOptionEnabledForCompany(moduleKey, optionKey) {
  const access = getEffectiveAccess();
  if (!access || !Array.isArray(access.company_modules) || access.company_modules.length === 0) {
    // Fallback antes de que termine la primera petición al servidor
    if (moduleKey === 'minero_ambiental') {
      const emp = store.getEmpresaActiva ? store.getEmpresaActiva() : null;
      const activeId = store.getEmpresaActivaId ? store.getEmpresaActivaId() : null;
      if (auth.isDemo && auth.isDemo()) return true;
      if (activeId === 'todas') {
        return (store.getEmpresas?.() || []).some((e) => e && e.has_mining_license === true);
      }
      return Boolean(emp && emp.has_mining_license === true);
    }
    return true;
  }
  const mod = access.company_modules.find((m) => m.module_key === moduleKey);
  if (!mod || !mod.is_enabled) return false;
  if (!optionKey) return true;
  return Array.isArray(mod.sub_options_enabled) && mod.sub_options_enabled.includes(optionKey);
}

export function getOptionPermissions(moduleKey, optionKey) {
  const access = getEffectiveAccess();
  const key = `${moduleKey}:${optionKey}`;
  if (access && access.effective_permissions) {
    const p = access.effective_permissions[key];
    if (p) return { can_view: Boolean(p.can_view), can_edit: Boolean(p.can_edit), can_admin: Boolean(p.can_admin) };
    return { can_view: false, can_edit: false, can_admin: false };
  }
  // Fallback temporal mientras carga la primera llamada
  const compOk = isOptionEnabledForCompany(moduleKey, optionKey);
  if (!compOk) return { can_view: false, can_edit: false, can_admin: false };
  if (auth.isSuperAdmin() || canManageCompanyUsers()) {
    return { can_view: true, can_edit: true, can_admin: true };
  }
  if (auth.isAuditor && auth.isAuditor()) {
    return { can_view: true, can_edit: false, can_admin: false };
  }
  return { can_view: true, can_edit: true, can_admin: false };
}

export function isRouteVisibleInNav(hash) {
  if (hash === '#dashboard') return true;
  if (hash === '#super-admin-empresas' || hash === '#super-admins' || hash === '#repositorio-base') {
    return auth.isSuperAdmin();
  }
  if (hash === '#usuarios-empresa') {
    return canManageCompanyUsers();
  }
  const meta = ROUTE_TO_OPTION[hash];
  if (!meta) return true;

  // En modo Super Admin sobre "Todas las empresas", mostrar módulos activos en al menos una empresa
  const activeId = store.getEmpresaActivaId ? store.getEmpresaActivaId() : null;
  if (auth.isSuperAdmin() && (!activeId || activeId === 'todas')) {
    if (meta.module_key === 'minero_ambiental') {
      return (store.getEmpresas?.() || []).some((e) => e && e.has_mining_license === true);
    }
    return true;
  }

  return getOptionPermissions(meta.module_key, meta.option_key).can_view;
}

export function checkRouteAccess(hash) {
  if (!hash || hash === '#dashboard' || hash === '#legal-consent') {
    return { allowed: true, reason: 'ok' };
  }
  if (hash === '#super-admin-empresas' || hash === '#super-admins' || hash === '#repositorio-base') {
    if (auth.isSuperAdmin()) return { allowed: true, reason: 'ok' };
    return {
      allowed: false,
      reason: 'super_admin_only',
      module_name: 'Administración SaaS',
      option_label: 'Panel exclusivo de Super Administrador'
    };
  }
  if (hash === '#usuarios-empresa') {
    if (canManageCompanyUsers()) return { allowed: true, reason: 'ok' };
    return {
      allowed: false,
      reason: 'company_admin_only',
      module_name: 'Administración de Empresa',
      option_label: 'Usuarios y permisos'
    };
  }

  const meta = ROUTE_TO_OPTION[hash];
  if (!meta) return { allowed: true, reason: 'ok' };

  const activeId = store.getEmpresaActivaId ? store.getEmpresaActivaId() : null;
  if (auth.isSuperAdmin() && (!activeId || activeId === 'todas')) {
    return { allowed: true, reason: 'ok' };
  }

  const companyHas = isOptionEnabledForCompany(meta.module_key, meta.option_key);
  if (!companyHas) {
    return {
      allowed: false,
      reason: 'plan_disabled',
      module_name: meta.module_name,
      option_label: meta.option_label
    };
  }

  const perms = getOptionPermissions(meta.module_key, meta.option_key);
  if (!perms.can_view) {
    return {
      allowed: false,
      reason: 'user_denied',
      module_name: meta.module_name,
      option_label: meta.option_label
    };
  }

  return { allowed: true, reason: 'ok', permissions: perms };
}

export function renderRestrictedAccessScreen(container, check) {
  if (!container) return;
  const esSuper = auth.isSuperAdmin();
  const access = getEffectiveAccess();
  const companyName = access?.company_name || store.getEmpresaActiva?.()?.razonSocial || 'esta empresa';
  const planName = access?.plan?.name || 'actual';

  let title = 'Acceso restringido';
  let subtitle = 'No cuentas con permisos suficientes para acceder a esta sección.';

  if (check.reason === 'plan_disabled') {
    title = 'Módulo no habilitado en su plan';
    subtitle = `La opción "${check.option_label}" (${check.module_name}) no está activa en el plan ${planName} de ${companyName}.`;
  } else if (check.reason === 'user_denied') {
    title = 'Acceso restringido para tu usuario';
    subtitle = `Tu cuenta no tiene asignado permiso de visualización para "${check.option_label}" (${check.module_name}). Solicita acceso al Administrador de Empresa.`;
  } else if (check.reason === 'super_admin_only') {
    title = 'Acceso exclusivo de Super Administrador';
    subtitle = 'Esta consola de gestión global de empresas y planes está reservada únicamente para el Super Administrador de Doctor Pyme.';
  } else if (check.reason === 'company_admin_only') {
    title = 'Acceso restringido a Administradores de Empresa';
    subtitle = 'La gestión de usuarios, credenciales y matriz de permisos solo puede ser administrada por el Administrador de Empresa o el Super Administrador.';
  }

  container.innerHTML = `
    <div class="ma-panel" style="max-width:38rem; margin:2rem auto;">
      <div class="ma-empty" style="padding:2.75rem 2rem; gap:0.875rem;">
        <div style="width:3rem; height:3rem; border-radius:9999px; background:var(--warn-bg); color:var(--warn-fg); border:1px solid var(--warn-border); display:flex; align-items:center; justify-content:center;">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <rect width="18" height="11" x="3" y="11" rx="2" ry="2"/>
            <path d="M7 11V7a5 5 0 0 1 10 0v4"/>
          </svg>
        </div>
        <div style="display:flex; flex-direction:column; gap:0.375rem;">
          <h2 style="margin:0; font-size:1.125rem; font-weight:600; color:var(--foreground);">${esc(title)}</h2>
          <p style="margin:0; font-size:0.875rem; color:var(--muted-foreground); line-height:1.5; max-width:30rem;">${esc(subtitle)}</p>
        </div>
        <div style="display:flex; flex-wrap:wrap; justify-content:center; gap:0.5rem; margin-top:0.5rem;">
          <a href="#dashboard" class="ma-btn-primary">Volver al Panel principal</a>
          ${esSuper && check.reason === 'plan_disabled' ? `<a href="#super-admin-empresas" class="ma-btn-secondary">Configurar módulos de la empresa</a>` : ''}
        </div>
      </div>
    </div>
  `;
}

// Modal obligatorio de cambio de contraseña en primer inicio de sesión
export function showMustChangePasswordModal(onCompleted) {
  const modalId = 'saas-must-change-pw-modal';
  if (document.getElementById(modalId)) return;

  const backdrop = document.createElement('div');
  backdrop.id = modalId;
  backdrop.className = 'ma-drawer-backdrop';
  backdrop.style.cssText = 'justify-content:center; align-items:center; padding:1rem; z-index:110;';
  backdrop.innerHTML = `
    <div style="width:min(28rem, 100%); background:var(--card); border:1px solid var(--border); border-radius:var(--radius); box-shadow:var(--shadow-pop); overflow:hidden;" role="dialog" aria-modal="true" aria-label="Cambio obligatorio de contraseña">
      <div class="ma-drawer-head">
        <h3>Actualiza tu contraseña inicial</h3>
      </div>
      <form id="saas-force-pw-form" style="padding:1.25rem; display:flex; flex-direction:column; gap:0.875rem;">
        <p class="ma-hint" style="margin:0; line-height:1.45;">
          Por seguridad, el administrador ha solicitado que establezcas una nueva contraseña personal antes de continuar.
        </p>
        <div class="ma-field">
          <label for="fpw-new">Nueva contraseña (mínimo 6 caracteres) *</label>
          <input id="fpw-new" type="password" required minlength="6" autocomplete="new-password" placeholder="Ingresa tu nueva contraseña">
        </div>
        <div class="ma-field">
          <label for="fpw-confirm">Confirmar nueva contraseña *</label>
          <input id="fpw-confirm" type="password" required minlength="6" autocomplete="new-password" placeholder="Repite tu nueva contraseña">
        </div>
        <div id="fpw-err" style="display:none; font-size:0.8125rem; color:var(--danger-fg); background:var(--danger-bg); border:1px solid var(--danger-border); border-radius:var(--radius); padding:0.5rem 0.75rem;"></div>
        <div style="display:flex; justify-content:flex-end; margin-top:0.25rem;">
          <button type="submit" id="fpw-submit" class="ma-btn-primary">Guardar nueva contraseña</button>
        </div>
      </form>
    </div>
  `;
  document.body.appendChild(backdrop);

  backdrop.querySelector('#saas-force-pw-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const p1 = backdrop.querySelector('#fpw-new').value;
    const p2 = backdrop.querySelector('#fpw-confirm').value;
    const errEl = backdrop.querySelector('#fpw-err');
    const btn = backdrop.querySelector('#fpw-submit');

    if (p1.length < 6) {
      errEl.textContent = 'La contraseña debe tener al menos 6 caracteres.';
      errEl.style.display = 'block';
      return;
    }
    if (p1 !== p2) {
      errEl.textContent = 'Las contraseñas no coinciden.';
      errEl.style.display = 'block';
      return;
    }
    errEl.style.display = 'none';
    btn.disabled = true;
    btn.textContent = 'Actualizando...';

    try {
      await saasFetch('/auth/change-password', { method: 'POST', body: { new_password: p1 } });
      if (auth.session) {
        auth.session.must_change_password = false;
        try { localStorage.setItem('DOCTOR_PYME_SESSION_V2', JSON.stringify(auth.session)); } catch { /* ignore */ }
      }
      if (cachedAccess) cachedAccess.must_change_password = false;
      backdrop.remove();
      if (typeof window.mostrarNotificacion === 'function') {
        window.mostrarNotificacion('Contraseña actualizada correctamente.', 'success');
      }
      if (onCompleted) onCompleted();
    } catch (err) {
      errEl.textContent = err.message;
      errEl.style.display = 'block';
      btn.disabled = false;
      btn.textContent = 'Guardar nueva contraseña';
    }
  });
}

if (typeof window !== 'undefined') {
  window.accessControl = {
    loadEffectiveAccess,
    invalidateAccessCache,
    getEffectiveAccess,
    checkRouteAccess,
    isRouteVisibleInNav,
    getOptionPermissions,
    canManageCompanyUsers
  };
}
