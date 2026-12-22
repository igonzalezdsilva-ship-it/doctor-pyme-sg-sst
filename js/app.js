// =============================================================================
// APLICACIÓN PRINCIPAL DOCTOR PYME SG-SST (ENRUTADOR Y CONTROLADOR GLOBAL)
// =============================================================================
import { store } from './store.js';
import { auth } from './auth.js';
import { initShell } from './shell.js';
import { renderDashboard } from './components/dashboard.js';
import { renderCompanies } from './components/companies.js';
import { renderEvaluation } from './components/evaluation.js';
import { renderMatrix } from './components/matrix.js';
import { renderWorkPlan } from './components/workplan.js';
import { renderAccidents } from './components/accidents.js';
import { renderReports } from './components/reports.js';
import { renderProcessMap } from './components/processMap.js';
import { renderDocumentation } from './components/documents.js';
import { renderTraining } from './components/training.js';
import { renderMaintenance } from './components/maintenance.js';
import { renderToolsModule } from './components/toolsManagement.js';
import { renderWorkerPortal } from './components/workerPortal.js';
import { renderAuditorView } from './components/auditorView.js';
import { renderLegalComplianceRepository, renderLegalConsentScreen } from './components/legalCompliance.js';
import { renderSuperAdmins } from './components/superAdmins.js';
import { renderMasterRepository } from './components/masterRepository.js';
import { renderBudget } from './components/budget.js';
import { renderCopasstCcl } from './components/copasstCcl.js';
import {
  renderMineroExplotacion,
  renderMineroPersonal,
  renderMineroContable,
  renderMineroRespel
} from './components/mineroAmbiental.js';
import { renderMineroCompensacion } from './components/mineroCompensacion.js';
import { renderSuperAdminCompanies } from './components/superAdminCompanies.js';
import { renderCompanyUsers } from './components/companyUsers.js';
import {
  loadEffectiveAccess,
  invalidateAccessCache,
  checkRouteAccess,
  renderRestrictedAccessScreen,
  showMustChangePasswordModal
} from './services/accessControl.js';
import { abrirModalIA } from './components/aiAssistant.js';
import './components/diagramViewer.js';
import './components/documentViewer.js';
import './components/companyPoliciesModal.js';
import './services/eppReports.js';

const routes = {
  '#dashboard': renderDashboard,
  '#empresas': renderCompanies,
  '#super-admins': renderSuperAdmins,
  '#repositorio-base': renderMasterRepository,
  '#procesos': renderProcessMap,
  '#evaluacion': renderEvaluation,
  '#matriz': renderMatrix,
  '#presupuesto': renderBudget,
  '#plan-trabajo': renderWorkPlan,
  '#accidentes': renderAccidents,
  '#copasst-ccl': renderCopasstCcl,
  '#sst/copasst-ccl': renderCopasstCcl,
  '#reportes': renderReports,
  '#documentos': renderDocumentation,
  '#capacitaciones': renderTraining,
  '#mantenimiento': renderMaintenance,
  '#herramientas': renderToolsModule,
  '#repositorio-legal': renderLegalComplianceRepository,
  '#admin/legal-compliance-repository': renderLegalComplianceRepository,
  '#legal-consent': renderLegalConsentScreen,
  '#portal-trabajador': renderWorkerPortal,
  '#auditoria-sst': renderAuditorView,
  '#minero-ambiental': renderMineroExplotacion,
  '#minero-ambiental/explotacion': renderMineroExplotacion,
  '#minero-ambiental/personal': renderMineroPersonal,
  '#minero-ambiental/contable': renderMineroContable,
  '#minero-ambiental/respel': renderMineroRespel,
  '#minero-ambiental/compensacion': renderMineroCompensacion,
  '#super-admin-empresas': renderSuperAdminCompanies,
  '#usuarios-empresa': renderCompanyUsers
};

function mostrarErrorEnPantalla(err) {
  const container = document.getElementById('main-content');
  if (container) {
    container.innerHTML = `
      <div class="bg-white border border-red-200 rounded-2xl p-8 text-center max-w-lg mx-auto shadow-sm my-8">
        <div class="w-14 h-14 bg-red-50 text-red-600 rounded-2xl flex items-center justify-center mx-auto mb-4 text-2xl font-bold">
          ⚠️
        </div>
        <h3 class="text-lg font-bold text-slate-800 mb-1">Inconveniente al cargar la sección</h3>
        <p class="text-xs text-slate-500 mb-4">${err?.message || 'Error inesperado al renderizar el módulo'}</p>
        <button onclick="window.location.hash='#dashboard'; window.location.reload();" class="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-semibold shadow-sm transition">
          Volver al Panel Principal
        </button>
      </div>
    `;
  }
}

const SERVER_AUTHORITATIVE_ROUTES = new Set([
  '#minero-ambiental',
  '#minero-ambiental/explotacion',
  '#minero-ambiental/personal',
  '#minero-ambiental/contable',
  '#minero-ambiental/respel',
  '#minero-ambiental/compensacion',
  '#super-admin-empresas',
  '#usuarios-empresa'
]);

let routerDebounceTimer = null;
let lastRouteRenderState = {
  hash: null,
  companyId: null,
  year: null,
  miningLicensed: null
};

function router(opts = {}) {
  if (routerDebounceTimer) {
    clearTimeout(routerDebounceTimer);
    routerDebounceTimer = null;
  }
  if (!auth.isAuthenticated()) return;

  let hash = window.location.hash || '#dashboard';
  if (hash === '#login') {
    hash = '#dashboard';
    window.history.replaceState(null, '', window.location.pathname + '#dashboard');
  }

  // Soporte para URLs amigables
  if (window.location.pathname.includes('/admin/legal-compliance-repository')) {
    hash = '#repositorio-legal';
  } else if (window.location.pathname.includes('/legal-consent')) {
    hash = '#legal-consent';
  }

  // Nota de Arquitectura: La Política de Tratamiento de Datos Personales (Ley 1581 / Ley 527)
  // se solicita, autoriza y firma 1 ÚNICA VEZ al momento de registrar/crear la empresa en el módulo Empresas Clientes.

  // Redirección inteligente por rol
  if (auth.isWorker() && (!window.location.hash || window.location.hash === '#dashboard')) {
    hash = '#portal-trabajador';
    window.location.hash = '#portal-trabajador';
  } else if (auth.isAuditor() && (!window.location.hash || window.location.hash === '#dashboard')) {
    hash = '#auditoria-sst';
    window.location.hash = '#auditoria-sst';
  }

  // Conmutación automática de Modo App Móvil vs Escritorio
  // Solo se activa mobile-app-mode si el usuario autenticado tiene rol TRABAJADOR
  // En la consola administrativa de index.html, el menú lateral (sidebar) siempre se preserva
  if (auth.isWorker()) {
    document.body.classList.add('mobile-app-mode');
  } else {
    document.body.classList.remove('mobile-app-mode');
  }

  // Actualizar clases activas en sidebar
  if (typeof window.shellOnRoute === 'function') window.shellOnRoute(hash);

  // Exigir cambio de contraseña si la cuenta tiene bandera must_change_password
  if (auth.getUser && auth.getUser()?.must_change_password === true) {
    showMustChangePasswordModal(() => router());
  }

  const preCompanyId = store.getEmpresaActivaId();
  const preYear = store.getAnioActivo();
  const preEmp = store.getEmpresaActiva();
  const preMiningLicensed = preEmp ? Boolean(preEmp.has_mining_license) : null;

  // En vistas server-authoritative (Minero Ambiental y consolas SaaS), evitar re-renderizar y
  // provocar parpadeos ante notificaciones de fondo del store si empresa/vigencia/licencia no cambiaron
  if (
    opts.reason === 'store' &&
    SERVER_AUTHORITATIVE_ROUTES.has(hash) &&
    lastRouteRenderState.hash === hash &&
    lastRouteRenderState.companyId === preCompanyId &&
    lastRouteRenderState.year === preYear &&
    lastRouteRenderState.miningLicensed === preMiningLicensed
  ) {
    return;
  }

  const isRouteChange = hash !== lastRouteRenderState.hash;

  // Protección de Rutas (Route Guard: Plan de Empresa ∩ Permisos del Usuario)
  const routeCheck = checkRouteAccess(hash);
  if (!routeCheck.allowed) {
    renderRestrictedAccessScreen(document.getElementById('main-content'), routeCheck);
    lastRouteRenderState = { hash, companyId: preCompanyId, year: preYear, miningLicensed: preMiningLicensed };
    if (isRouteChange && !opts.preserveScroll) {
      document.getElementById('shell-main')?.scrollTo(0, 0);
      window.scrollTo(0, 0);
    }
    return;
  }

  const renderFn = routes[hash] || renderDashboard;

  try {
    const container = document.getElementById('main-content');
    const res = renderFn(container);
    if (res instanceof Promise) {
      res.catch(err => {
        console.error("Error en renderizado asíncrono:", err);
        mostrarErrorEnPantalla(err);
      });
    }
  } catch (err) {
    console.error("Error al ejecutar renderFn:", err);
    mostrarErrorEnPantalla(err);
  }

  const postEmp = store.getEmpresaActiva();
  lastRouteRenderState = {
    hash,
    companyId: store.getEmpresaActivaId(),
    year: store.getAnioActivo(),
    miningLicensed: postEmp ? Boolean(postEmp.has_mining_license) : null
  };

  if (isRouteChange && !opts.preserveScroll) {
    document.getElementById('shell-main')?.scrollTo(0, 0);
    window.scrollTo(0, 0);
  }
}

// Selector de Empresa en la Cabecera y Controles de Permisos RBAC
export function actualizarSelectorCabecera() {
  const select = document.getElementById('header-company-select');
  if (!select) return;

  const esSuperAdmin = auth.isSuperAdmin();
  const esConsultor = auth.isConsultor ? auth.isConsultor() : false;
  const empresas = store.getEmpresas();
  const activaId = store.getEmpresaActivaId();
  const puedeSeleccionarEmpresa = esSuperAdmin || (esConsultor && empresas.length > 1);

  let nextCompanyOptionsHtml = '';
  if (esSuperAdmin) {
    select.disabled = false;
    select.classList.remove('cursor-default', 'opacity-95');
    select.classList.add('cursor-pointer');
    nextCompanyOptionsHtml = `
      <option value="todas" ${activaId === 'todas' ? 'selected' : ''}>Todas las empresas (panel global)</option>
      ${empresas.map(e => `
        <option value="${e.id}" ${activaId === e.id ? 'selected' : ''}>
          ${e.razonSocial} · NIT ${e.nit || 'sin NIT'}
        </option>
      `).join('')}
    `;
  } else if (puedeSeleccionarEmpresa) {
    // Consultor SST con múltiples empresas asignadas: solo muestra sus empresas asignadas
    select.disabled = false;
    select.classList.remove('cursor-default', 'opacity-95');
    select.classList.add('cursor-pointer');
    nextCompanyOptionsHtml = empresas.map(e => `
      <option value="${e.id}" ${activaId === e.id ? 'selected' : ''}>
        ${e.razonSocial} · NIT ${e.nit || 'sin NIT'}
      </option>
    `).join('');
  } else {
    // Empresa Cliente (ADMIN_PYME) o Trabajador: estrictamente bloqueado a su única empresa
    select.disabled = true;
    select.classList.remove('cursor-pointer');
    select.classList.add('cursor-default', 'opacity-95');
    nextCompanyOptionsHtml = empresas.length > 0
      ? empresas.map(e => `
          <option value="${e.id}" ${activaId === e.id || empresas.length === 1 ? 'selected' : ''}>
            ${e.razonSocial} · NIT ${e.nit || 'sin NIT'}
          </option>
        `).join('')
      : `<option value="">Sin empresa asignada</option>`;
  }
  if (select._lastHtml !== nextCompanyOptionsHtml) {
    select.innerHTML = nextCompanyOptionsHtml;
    select._lastHtml = nextCompanyOptionsHtml;
  }

  // Ocultar/mostrar controles exclusivos de Super Administrador en Cabecera y Sidebar
  const headerBtnNuevaEmpresa = document.querySelector('header a[href="#empresas"]');
  if (headerBtnNuevaEmpresa) {
    headerBtnNuevaEmpresa.classList.toggle('hidden', !esSuperAdmin);
  }

  const sidebarLinkEmpresas = document.querySelector('aside a.nav-link[href="#empresas"]');
  if (sidebarLinkEmpresas) {
    const labelTitle = esSuperAdmin ? 'Empresas clientes' : 'Perfil de empresa';
    if (sidebarLinkEmpresas.getAttribute('data-title') !== labelTitle) {
      sidebarLinkEmpresas.setAttribute('data-title', labelTitle);
      const existingSpan = sidebarLinkEmpresas.querySelector('.sidebar-text');
      if (existingSpan) {
        existingSpan.textContent = labelTitle;
      } else {
        const svgIcon = sidebarLinkEmpresas.querySelector('svg');
        sidebarLinkEmpresas.innerHTML = '';
        if (svgIcon) sidebarLinkEmpresas.appendChild(svgIcon);
        const spanText = document.createElement('span');
        spanText.className = 'sidebar-text truncate';
        spanText.textContent = labelTitle;
        sidebarLinkEmpresas.appendChild(spanText);
      }
    }
  }

  const sidebarLinkRepoBase = document.querySelector('aside a.nav-link[href="#repositorio-base"]');
  if (sidebarLinkRepoBase) {
    sidebarLinkRepoBase.classList.toggle('hidden', !esSuperAdmin);
  }

  const sidebarLinkSuperAdminEmp = document.querySelector('aside a.nav-link[href="#super-admin-empresas"]');
  if (sidebarLinkSuperAdminEmp) {
    sidebarLinkSuperAdminEmp.classList.toggle('hidden', !esSuperAdmin);
  }

  const sidebarLinkSuperAdmins = document.querySelector('aside a.nav-link[href="#super-admins"]');
  if (sidebarLinkSuperAdmins) {
    sidebarLinkSuperAdmins.classList.toggle('hidden', !esSuperAdmin);
  }
  const sidebarSuperAdminGroup = document.getElementById('sidebar-superadmin-group');
  if (sidebarSuperAdminGroup) {
    sidebarSuperAdminGroup.classList.toggle('hidden', !esSuperAdmin);
  }

  // Ocultar selector rápido de rol (Admin | Trabajador | Auditor) y Respaldo/Restaurar global si no es Super Admin
  const quickRoleBtn = document.querySelector('aside button[onclick*="cambiarRol"]');
  if (quickRoleBtn && quickRoleBtn.parentElement) {
    quickRoleBtn.parentElement.classList.toggle('hidden', !esSuperAdmin);
  }
  const btnBackup = document.getElementById('btn-exportar-backup');
  if (btnBackup && btnBackup.parentElement) {
    btnBackup.parentElement.classList.toggle('hidden', !esSuperAdmin);
  }

  // Reflejar Logotipo Oficial de la Empresa Activa en la barra superior (sin re-asignar src si no cambió)
  const logoContainer = document.getElementById('header-company-logo-container');
  const logoImg = document.getElementById('header-company-logo-img');
  const empActiva = store.getEmpresaActiva();
  if (logoContainer && logoImg) {
    if (empActiva && empActiva.logoUrl) {
      if (logoImg.getAttribute('data-logo-url') !== empActiva.logoUrl) {
        logoImg.src = empActiva.logoUrl;
        logoImg.setAttribute('data-logo-url', empActiva.logoUrl);
      }
      logoImg.title = `${empActiva.razonSocial} • Rep. Legal: ${empActiva.representanteLegal || 'No especificado'}`;
      logoContainer.classList.remove('hidden');
    } else {
      logoContainer.classList.add('hidden');
    }
  }

  actualizarSelectorAnioCabecera();
  if (typeof window.renderTenantSwitcher === 'function') window.renderTenantSwitcher();
  if (typeof window.shellOnRoute === 'function') window.shellOnRoute(window.location.hash || '#dashboard');
}

window.actualizarSelectorCabecera = actualizarSelectorCabecera;

// Selector General de Año en la Cabecera (Iniciando en 2025)
export function actualizarSelectorAnioCabecera() {
  const select = document.getElementById('header-year-select');
  if (!select) return;

  const anios = store.getAniosDisponibles();
  const anioActivo = store.getAnioActivo();

  const nextHtml = anios.map(a => `
    <option value="${a}" ${anioActivo === a ? 'selected' : ''}>
      ${a}
    </option>
  `).join('');
  if (select._lastHtml !== nextHtml) {
    select.innerHTML = nextHtml;
    select._lastHtml = nextHtml;
  }
}

window.actualizarSelectorAnioCabecera = actualizarSelectorAnioCabecera;

window.cambiarEmpresaActiva = function(id) {
  if (!id) return;
  if (auth.isWorker() && document.body.classList.contains('mobile-app-mode')) {
    const user = auth.getUser();
    if (user?.empresaId) {
      store.setEmpresaActivaId(user.empresaId, { silent: true });
    }
    return;
  }
  store.setEmpresaActivaId(id, { silent: true });
  invalidateAccessCache();
  loadEffectiveAccess(id, true).finally(() => {
    actualizarSelectorCabecera();
    router({ reason: 'company_switch' });
  });
};

window.cambiarAnioActivo = function(anio) {
  window._dpUserSelectedYear = true;
  store.setAnioActivo(anio, { silent: true });
  actualizarSelectorAnioCabecera();
  window.mostrarNotificacion(`Vigencia cambiada al Año ${anio}`);
  router({ reason: 'year_switch' });
};

// Modal interactivo para aperturar nueva vigencia anual
window.abrirModalNuevoAnio = function() {
  const modalId = 'modal-nuevo-anio-sst';
  let modal = document.getElementById(modalId);
  if (!modal) {
    modal = document.createElement('div');
    modal.id = modalId;
    modal.className = 'fixed inset-0 bg-slate-950/85 z-50 flex items-center justify-center p-4 transition-all animate-fadeIn';
    document.body.appendChild(modal);
  }

  const anios = store.getAniosDisponibles();
  const anioActivo = store.getAnioActivo();
  const empresaActiva = store.getEmpresaActiva();
  const siguienteAnio = (Math.max(...anios.map(a => parseInt(a, 10))) + 1).toString();

  modal.innerHTML = `
    <div class="bg-white rounded-2xl max-w-md w-full shadow-2xl border border-slate-200 overflow-hidden transform transition-all">
      <div class="px-6 py-4 bg-indigo-900 text-white flex items-center justify-between">
        <div class="flex items-center gap-2.5">
          <span class="p-2 bg-indigo-800 rounded-xl text-lg">📅</span>
          <div>
            <h3 class="font-bold text-sm text-white">Habilitar Nueva Vigencia Anual</h3>
            <p class="text-[11px] text-indigo-200">Autoevaluación de Estándares Mínimos por Año</p>
          </div>
        </div>
        <button onclick="document.getElementById('${modalId}').remove()" class="text-indigo-300 hover:text-white transition p-1">
          ✕
        </button>
      </div>

      <div class="p-6 space-y-4">
        ${empresaActiva ? `
          <div class="p-3 bg-indigo-50/80 rounded-xl border border-indigo-100 text-xs">
            <span class="text-indigo-950 font-bold block">${empresaActiva.razonSocial}</span>
            <span class="text-indigo-700 text-[11px]">NIT: ${empresaActiva.nit} • ${empresaActiva.estandaresAplicables} Estándares Mínimos</span>
          </div>
        ` : `
          <div class="p-3 bg-amber-50 rounded-xl border border-amber-200 text-xs text-amber-800">
            Apertura de año a nivel global.
          </div>
        `}

        <div>
          <label class="block text-xs font-bold text-slate-700 uppercase mb-1">
            Nuevo Año de Vigencia a Aperturar:
          </label>
          <input type="number" id="input-nuevo-anio-valor" min="2025" max="2050" value="${siguienteAnio}" class="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-sm font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500">
          <p class="text-[11px] text-slate-500 mt-1">La plataforma gestiona vigencias históricas y actuales iniciando desde el año 2025.</p>
        </div>

        <div class="p-3.5 bg-slate-50 rounded-xl border border-slate-200 space-y-2">
          <label class="flex items-start gap-2.5 cursor-pointer">
            <input type="checkbox" id="check-copiar-base-anio" checked class="mt-0.5 rounded text-indigo-600 focus:ring-indigo-500">
            <div>
              <span class="text-xs font-bold text-slate-800 block">Copiar estructura base y documentos guía del año anterior</span>
              <span class="text-[11px] text-slate-500 block mt-0.5">Traspasa los enlaces a Google Docs/Sheets y justificaciones preliminares para agilizar la auditoría de la nueva vigencia.</span>
            </div>
          </label>

          <div class="pt-2 border-t border-slate-200/80 flex items-center justify-between text-xs">
            <span class="text-slate-600 font-medium">Tomar base del año:</span>
            <select id="select-anio-base-origen" class="px-2 py-1 bg-white border border-slate-300 rounded-lg text-xs font-bold text-slate-700">
              ${anios.map(a => `<option value="${a}" ${a === anioActivo ? 'selected' : ''}>Año ${a}</option>`).join('')}
            </select>
          </div>
        </div>

        <div class="flex items-center justify-end gap-2 pt-2">
          <button type="button" onclick="document.getElementById('${modalId}').remove()" class="px-4 py-2 border border-slate-200 hover:bg-slate-100 text-slate-700 rounded-xl text-xs font-semibold transition">
            Cancelar
          </button>
          <button type="button" id="btn-confirmar-nuevo-anio" class="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold shadow-md transition flex items-center gap-1.5">
            <span>Habilitar y Abrir Año</span>
          </button>
        </div>
      </div>
    </div>
  `;

  document.getElementById('btn-confirmar-nuevo-anio').onclick = () => {
    const inputVal = document.getElementById('input-nuevo-anio-valor')?.value?.trim();
    const copiarBase = document.getElementById('check-copiar-base-anio')?.checked;
    const anioOrigen = document.getElementById('select-anio-base-origen')?.value;

    if (!inputVal || !/^\d{4}$/.test(inputVal) || parseInt(inputVal, 10) < 2025) {
      alert("Por favor ingresa un año válido de 4 dígitos a partir del 2025 (ej. 2026, 2027).");
      return;
    }

    const cId = store.getEmpresaActivaId();
    const ok = store.abrirNuevoAnio(cId, inputVal, { copiarDeAnioAnterior: copiarBase, anioOrigen });
    if (ok) {
      document.getElementById(modalId)?.remove();
      actualizarSelectorCabecera();
      window.mostrarNotificacion(`¡Vigencia ${inputVal} aperturada exitosamente!`);
      router();
    } else {
      alert("No se pudo aperturar el año seleccionado. Verifica que haya una empresa activa seleccionada.");
    }
  };
};

// Sistema global de notificaciones visuales tipo Toast (Doctor Pyme)
window.mostrarNotificacion = function(mensaje, tipo = 'success') {
  let toastContainer = document.getElementById('toast-container');
  if (!toastContainer) {
    toastContainer = document.createElement('div');
    toastContainer.id = 'toast-container';
    toastContainer.className = 'fixed bottom-20 md:bottom-5 right-4 md:right-5 z-50 flex flex-col gap-2 max-w-sm pointer-events-none';
    document.body.appendChild(toastContainer);
  }

  const toast = document.createElement('div');
  toast.setAttribute('role', 'status');
  toast.style.cssText = tipo === 'success'
    ? 'background: var(--card); color: var(--ok-fg); border: 1px solid var(--ok-border);'
    : 'background: var(--card); color: var(--danger-fg); border: 1px solid var(--danger-border);';
  toast.className = 'rounded-lg px-4 py-3 text-sm font-medium pointer-events-auto transform translate-y-2 opacity-0 transition duration-150 ease-out';
  toast.style.boxShadow = 'var(--shadow-pop)';
  toast.textContent = String(mensaje).replace(/^[^\p{L}\p{N}¿¡]+/u, '');
  toastContainer.appendChild(toast);

  requestAnimationFrame(() => {
    toast.classList.remove('translate-y-2', 'opacity-0');
    toast.classList.add('translate-y-0', 'opacity-100');
  });

  setTimeout(() => {
    toast.classList.add('opacity-0', 'translate-y-2');
    setTimeout(() => toast.remove(), 300);
  }, 3500);
};

// Inicialización de la aplicación (resistente a diferimiento de módulos y readyState)
async function initApp() {
  // Asegurar que la base de datos del servidor se sincronice antes del login en navegadores nuevos
  try {
    await store.sincronizarConServidorFisico();
  } catch (e) {
    console.warn("Sincronización previa a login offline:", e);
  }

  // Verificación de Autenticación / Inicio de Sesión
  if (!auth.isAuthenticated()) {
    auth.renderLoginScreen(document.getElementById('app-root'), (user) => {
      const targetHash = user?.rol === 'Trabajador' ? '#portal-trabajador' : (user?.rol === 'Auditor' ? '#auditoria-sst' : '#dashboard');
      window.history.replaceState(null, '', window.location.pathname + targetHash);
      window.location.reload();
    });
    return;
  }

  // Cargar datos de usuario autenticado
  const user = auth.getUser();
  if (user) {
    const nameEl = document.getElementById('user-display-name');
    const roleEl = document.getElementById('user-display-role');
    if (nameEl) nameEl.innerText = user.nombre;
    if (roleEl) roleEl.innerText = user.rol;
    const avatarEl = document.getElementById('user-avatar');
    if (avatarEl) {
      const w = String(user.nombre || '').replace(/^(Ing\.|Dr\.|Dra\.)\s+/i, '').trim().split(/\s+/).filter(Boolean);
      avatarEl.textContent = ((w[0] || 'D')[0] + (w[1] ? w[1][0] : '')).toUpperCase();
    }
  }

  // Shell global (sidebar agrupada, Tenant Switcher, Bottom Nav móvil)
  initShell();

  // Control de Cinta Colapsable de Menú Lateral (Bloque 1)
  const appSidebar = document.getElementById('app-sidebar');
  const btnToggleSidebar = document.getElementById('btn-toggle-sidebar');
  const sidebarLogoContainer = document.getElementById('sidebar-logo-container');

  if (appSidebar && btnToggleSidebar) {
    const applySidebarState = (collapsed) => {
      appSidebar.classList.toggle('sidebar-collapsed', collapsed);
      const icon = btnToggleSidebar.querySelector('svg');
      if (icon) icon.classList.toggle('rotate-180', collapsed);
      btnToggleSidebar.title = collapsed ? "Expandir menú" : "Contraer menú";
      btnToggleSidebar.setAttribute('aria-label', collapsed ? 'Expandir menú' : 'Contraer menú');
    };

    const isCollapsedSaved = localStorage.getItem('DOCTOR_PYME_SIDEBAR_COLLAPSED') === 'true';
    if (isCollapsedSaved) {
      applySidebarState(true);
    }

    btnToggleSidebar.addEventListener('click', (e) => {
      e.stopPropagation();
      const isCollapsed = !appSidebar.classList.contains('sidebar-collapsed');
      applySidebarState(isCollapsed);
      localStorage.setItem('DOCTOR_PYME_SIDEBAR_COLLAPSED', isCollapsed ? 'true' : 'false');
    });

    if (sidebarLogoContainer) {
      sidebarLogoContainer.addEventListener('click', () => {
        if (appSidebar.classList.contains('sidebar-collapsed')) {
          applySidebarState(false);
          localStorage.setItem('DOCTOR_PYME_SIDEBAR_COLLAPSED', 'false');
        }
      });
    }
  }

  // Banner y Control de Modo Demostración (Bloque 4)
  const demoBanner = document.getElementById('banner-demo-mode');
  if (demoBanner) {
    if (auth.isDemo && auth.isDemo()) {
      demoBanner.classList.remove('hidden');
    } else {
      demoBanner.classList.add('hidden');
    }
  }

  window.salirModoDemo = () => {
    if (confirm("¿Deseas salir del entorno de demostración interactiva?")) {
      auth.logout();
      window.location.hash = '#login';
      window.location.reload();
    }
  };

  document.getElementById('btn-logout')?.addEventListener('click', () => {
    if (confirm("¿Deseas cerrar tu sesión en Doctor Pyme?")) {
      auth.logout();
    }
  });

  actualizarSelectorCabecera();
  // initAiAssistantWidget desactivado según requerimiento de usuario
  
  const select = document.getElementById('header-company-select');
  if (select) {
    select.addEventListener('change', (e) => {
      window.cambiarEmpresaActiva(e.target.value);
    });
  }

  const yearSelect = document.getElementById('header-year-select');
  if (yearSelect) {
    yearSelect.addEventListener('change', (e) => {
      window.cambiarAnioActivo(e.target.value);
    });
  }

  // Monitoreo en tiempo real del estado de guardado seguro
  store.onSaveStatus((info) => {
    const dot = document.getElementById('save-status-dot');
    const text = document.getElementById('save-status-text');
    const btn = document.getElementById('header-save-indicator');
    if (!dot || !text || !btn) return;

    if (info.status === 'ok') {
      const hora = new Date(info.timestamp).toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit' });
      btn.setAttribute('data-state', 'ok');
      text.innerText = `Sincronizado ${hora}`;
      btn.title = 'Sincronizado con el servidor y respaldo local. Abrir centro de resguardo.';
    } else if (info.status === 'syncing') {
      btn.setAttribute('data-state', 'syncing');
      text.innerText = 'Sincronizando…';
    } else {
      btn.setAttribute('data-state', 'offline');
      text.innerText = 'Sin conexión · pendiente';
      btn.title = 'Cambios guardados en este equipo, pendientes de subir al servidor.';
    }
  });

  window.forzarSincronizacionManual = async function() {
    const ok = await store.forzarSincronizacion();
    actualizarSelectorCabecera();
    router();
    if (ok) {
      window.mostrarNotificacion?.('🟢 100% Sincronizado con Servidor Central');
    } else {
      window.mostrarNotificacion?.('🔴 Sin conexión con el servidor. Cambios protegidos en caché local.');
    }
  };

  // Backup & Restore
  document.getElementById('btn-exportar-backup')?.addEventListener('click', () => {
    store.exportarJSON();
  });

  document.getElementById('input-importar-backup')?.addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (file) {
      const reader = new FileReader();
      reader.onload = (event) => {
        const ok = store.importarJSON(event.target.result);
        if (ok) {
          alert("¡Copia de respaldo restaurada exitosamente!");
          actualizarSelectorCabecera();
          router();
        } else {
          alert("El archivo seleccionado no tiene el formato válido de SG-SST.");
        }
      };
      reader.readAsText(file);
    }
  });

  window.addEventListener('hashchange', () => router({ reason: 'hashchange' }));

  // Suscribirse a cambios del store para re-renderizado reactivo inteligente sin parpadeos
  store.subscribe(() => {
    actualizarSelectorCabecera();

    // Si el usuario está interactuando activamente con un formulario, input, drawer o modal, no interrumpir con re-renderizado
    const activeEl = document.activeElement;
    const isTyping = activeEl && (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA' || activeEl.tagName === 'SELECT' || activeEl.isContentEditable);
    const isModalOpen = document.querySelector(
      '.ma-drawer-backdrop, #tenant-pop.is-open, #shell-actions-menu.is-open, #modal-nuevo-anio-sst, #modal-diagnostico-almacenamiento, ' +
      '#modal-empresa:not(.hidden), #modal-riesgo:not(.hidden), #modal-pat:not(.hidden), #modal-accidente:not(.hidden), ' +
      '#modal-doc-vincular:not(.hidden), #modal-visor-documento:not(.hidden), #modal-visor-diagrama:not(.hidden), [role="dialog"]:not(.hidden):not(.tenant-pop)'
    );

    if (isTyping || isModalOpen) {
      return;
    }

    if (routerDebounceTimer) clearTimeout(routerDebounceTimer);
    routerDebounceTimer = setTimeout(() => {
      routerDebounceTimer = null;
      router({ preserveScroll: true, reason: 'store' });
    }, 200);
  });

  // Cargar permisos efectivos y ejecutar un único render inicial limpio (store ya fue sincronizado al inicio de initApp)
  await loadEffectiveAccess(null, true);
  if (routerDebounceTimer) {
    clearTimeout(routerDebounceTimer);
    routerDebounceTimer = null;
  }
  actualizarSelectorCabecera();
  router({ reason: 'init' });
}

// Modal Diagnóstico de Almacenamiento Seguro y Trazabilidad (Decreto 1072)
window.mostrarDiagnosticoAlmacenamiento = function() {
  const diag = store.getStorageDiagnostics();
  const empresa = store.getEmpresaActiva();
  const modalId = 'modal-diagnostico-almacenamiento';

  const modalExistente = document.getElementById(modalId);
  if (modalExistente) modalExistente.remove();

  const modalHtml = `
    <div id="${modalId}" class="fixed inset-0 z-50 bg-slate-900/75 flex items-center justify-center p-4">
      <div class="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-xl overflow-hidden max-h-[90vh] flex flex-col">
        
        <div class="bg-gradient-to-r from-emerald-600 to-teal-700 p-5 text-white flex justify-between items-center flex-shrink-0">
          <div class="flex items-center gap-3">
            <div class="w-10 h-10 rounded-xl bg-white/20 flex items-center justify-center text-xl shadow-inner">
              🛡️
            </div>
            <div>
              <h3 class="font-bold text-base leading-tight">Persistencia Física & Trazabilidad SG-SST</h3>
              <p class="text-xs text-emerald-100">Decreto 1072 de 2015 (Art. 2.2.4.6.13) & Res. 0312</p>
            </div>
          </div>
          <button onclick="document.getElementById('${modalId}').remove()" class="text-white/80 hover:text-white text-xl font-bold p-1 cursor-pointer">✕</button>
        </div>

        <div class="p-6 space-y-4 overflow-y-auto flex-1">
          
          <!-- Triple Motor de Persistencia -->
          <div class="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div class="p-3 bg-indigo-50/80 border border-indigo-200 rounded-xl">
              <div class="flex items-center gap-1.5 text-indigo-900 font-bold text-xs mb-1">
                <span id="diag-disk-dot" class="w-2.5 h-2.5 rounded-full bg-indigo-600 animate-pulse"></span> Disco Persistente
              </div>
              <p id="diag-disk-path" class="text-[11px] text-slate-700 font-semibold truncate" title="data/database.json">/app/data (Verificando…)</p>
              <p id="diag-disk-free" class="text-[10px] text-indigo-700 mt-0.5 font-bold">Escritura atómica fsync</p>
            </div>

            <div class="p-3 bg-emerald-50 border border-emerald-200 rounded-xl">
              <div class="flex items-center gap-1.5 text-emerald-800 font-bold text-xs mb-1">
                <span class="w-2 h-2 rounded-full bg-emerald-600"></span> Optimización Media
              </div>
              <p id="diag-storage-used" class="text-[11px] text-slate-600 font-medium">Consultando…</p>
              <p id="diag-storage-saved" class="text-[10px] text-emerald-700 mt-0.5">WebP · PDF · GZIP-9 · SHA-256</p>
            </div>

            <div class="p-3 bg-blue-50 border border-blue-200 rounded-xl">
              <div class="flex items-center gap-1.5 text-blue-800 font-bold text-xs mb-1">
                <span class="w-2 h-2 rounded-full bg-blue-600"></span> Caché + IndexedDB
              </div>
              <p class="text-[11px] text-slate-600 font-medium">Local: <strong>${diag.sizeKB} KB</strong></p>
              <p class="text-[10px] text-blue-700 mt-0.5">Respaldo instantáneo offline</p>
            </div>
          </div>

          <!-- Resumen de registros asegurados -->
          <div class="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-2">
            <div class="text-xs font-bold text-slate-700 uppercase tracking-wider flex justify-between">
              <span>Registros Asegurados en Servidor:</span>
              <span class="text-indigo-600 font-extrabold truncate max-w-[200px]">${empresa ? empresa.razonSocial : 'Ladrillos Ochoa Ltda.'}</span>
            </div>
            <div class="grid grid-cols-3 gap-2 text-center pt-1">
              <div class="bg-white p-2 rounded-lg border border-slate-200 shadow-2xs">
                <span class="text-xs font-black text-slate-800 block">${diag.totalEvaluaciones}</span>
                <span class="text-[10px] text-slate-500">Evaluaciones</span>
              </div>
              <div class="bg-white p-2 rounded-lg border border-slate-200 shadow-2xs">
                <span class="text-xs font-black text-slate-800 block">${diag.totalMatriz}</span>
                <span class="text-[10px] text-slate-500">Riesgos GTC 45</span>
              </div>
              <div class="bg-white p-2 rounded-lg border border-slate-200 shadow-2xs">
                <span class="text-xs font-black text-slate-800 block">${diag.totalPlan}</span>
                <span class="text-[10px] text-slate-500">Actividades PAT</span>
              </div>
            </div>
            <p class="text-[11px] text-slate-500 pt-1 flex items-center justify-between">
              <span>🕒 Última sincronización física:</span>
              <strong class="text-emerald-700 font-bold">${new Date(diag.lastSaved).toLocaleTimeString()}</strong>
            </p>
          </div>

          <!-- Pestañas de Acciones Especiales (Backups & Auditoría) -->
          <div class="border border-slate-200 rounded-xl p-3 bg-white space-y-2.5">
            <div class="flex items-center justify-between">
              <span class="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                <span>🗄️</span> Copias Automáticas & Trazabilidad Legal
              </span>
              <div class="flex gap-1.5">
                <button onclick="window.cargarListaBackups()" class="px-2.5 py-1 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-[11px] font-bold rounded-lg transition cursor-pointer">
                  Ver Backups (.json.gz)
                </button>
                <button onclick="window.cargarListaAuditoria()" class="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-bold rounded-lg transition cursor-pointer">
                  Libro Trazabilidad
                </button>
              </div>
            </div>
            <div id="contenedor-detalle-respaldos" class="text-xs text-slate-500 bg-slate-50 p-2.5 rounded-lg border border-dashed border-slate-300">
              Presiona <strong>Ver Backups</strong> para consultar las copias históricas almacenadas en tu disco duro (carpeta <code>backups/</code>).
            </div>
          </div>

          <!-- Acciones de Descarga de Respaldo y Sincronización -->
          <div class="border border-amber-200 bg-amber-50/70 rounded-xl p-3 space-y-2">
            <div class="flex items-center justify-between">
              <span class="text-xs font-bold text-amber-900">🗑️ Bóveda de Recuperación (Papelera 30 días)</span>
              <span class="text-[10px] font-bold text-amber-700">${store.getDeletedVault(empresa?.id).length} registros</span>
            </div>
            <div class="max-h-28 overflow-y-auto space-y-1">
              ${
                store.getDeletedVault(empresa?.id).length > 0
                  ? store.getDeletedVault(empresa?.id).slice(0, 6).map(v => `
                    <div class="flex items-center justify-between bg-white px-2.5 py-1.5 rounded-lg border border-amber-200 text-[11px]">
                      <span class="truncate font-semibold text-slate-700">[${v.type}] ${v.label}</span>
                      <button onclick="window.restaurarDesdeBoveda('${v.vault_id}')" class="px-2 py-0.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded font-bold text-[10px] cursor-pointer">♻️ Restaurar</button>
                    </div>
                  `).join('')
                  : '<div class="text-[11px] text-slate-500">No hay empresas ni trabajadores eliminados en los últimos 30 días.</div>'
              }
            </div>
          </div>

          <div class="flex flex-wrap gap-2 pt-1 flex-shrink-0">
            <button onclick="window.forzarSincronizacionManual()" class="py-2.5 px-3.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold transition flex items-center justify-center gap-1.5 shadow-sm cursor-pointer">
              🔄 Forzar Sincronización Ahora
            </button>
            <button onclick="store.exportarRespaldoCompleto();" class="flex-1 py-2.5 px-4 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition flex items-center justify-center gap-2 shadow-sm cursor-pointer">
              <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4"></path></svg>
              Descargar Respaldo Completo (.dpbackup)
            </button>
            <button onclick="document.getElementById('${modalId}').remove();" class="py-2.5 px-4 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition cursor-pointer">
              Cerrar
            </button>
          </div>

        </div>

      </div>
    </div>
  `;

  document.body.insertAdjacentHTML('beforeend', modalHtml);

  // Hidratar en vivo con /api/health y /api/storage/metrics de la empresa activa
  (async () => {
    try {
      const fmtB = (b) => {
        const n = Number(b || 0);
        if (n < 1024) return `${n} B`;
        if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
        return `${(n / 1024 / 1024).toFixed(2)} MB`;
      };
      const apiPrefix = window.location.pathname.startsWith('/sst') ? '/sst' : '';
      const headers = window.auth?.getAuthHeaders ? window.auth.getAuthHeaders() : {};
      const cidQuery = empresa?.id ? `?company_id=${encodeURIComponent(empresa.id)}` : '';
      const [hResp, mResp] = await Promise.all([
        fetch(`${apiPrefix}/api/health`, { headers }),
        fetch(`${apiPrefix}/api/storage/metrics${cidQuery}`, { headers })
      ]);
      if (hResp.ok) {
        const h = await hResp.json();
        const pEl = document.getElementById('diag-disk-path');
        const fEl = document.getElementById('diag-disk-free');
        const dEl = document.getElementById('diag-disk-dot');
        if (pEl) pEl.textContent = `${h.data_dir || '/app/data'} · BD ${fmtB(h.database?.bytes)}`;
        if (fEl) fEl.textContent = h.disk?.writable
          ? `Escribible · ${h.disk?.free_bytes ? `${fmtB(h.disk.free_bytes)} libres` : 'OK'} · ${h.backups?.count || 0} backups .gz`
          : 'Alerta: disco sin permiso de escritura';
        if (dEl) dEl.className = `w-2.5 h-2.5 rounded-full ${h.disk?.writable ? 'bg-emerald-600' : 'bg-rose-600'}`;
      }
      if (mResp.ok) {
        const m = await mResp.json();
        const g = m.global || {};
        const uEl = document.getElementById('diag-storage-used');
        const sEl = document.getElementById('diag-storage-saved');
        if (uEl) uEl.innerHTML = `Real: <strong>${fmtB(g.real_disk_bytes)}</strong> (${g.files_count || 0} archivos)`;
        if (sEl) sEl.textContent = `Ahorrado: ${fmtB(g.total_saved_bytes)} (-${g.savings_pct || 0}%) · ${g.deduplicated_files_count || 0} dedup`;
      }
    } catch { /* modo offline */ }
  })();
};

window.restaurarDesdeBoveda = function(vaultId) {
  if (store.restoreFromVault(vaultId)) {
    document.getElementById('modal-diagnostico-almacenamiento')?.remove();
    window.mostrarDiagnosticoAlmacenamiento();
    actualizarSelectorCabecera();
    router();
    window.mostrarNotificacion?.('♻️ Registro restaurado desde la Bóveda de Recuperación.');
  }
};

// Cargar listado de backups físicos disponibles en el servidor
window.cargarListaBackups = async function() {
  const container = document.getElementById('contenedor-detalle-respaldos');
  if (!container) return;
  container.innerHTML = '<div class="text-center py-2 text-indigo-600 font-semibold">Consultando copias en disco duro (backups/)...</div>';

  const backups = await store.getBackupsList();
  if (!backups || backups.length === 0) {
    container.innerHTML = '<div class="text-slate-500 py-1">Aún no hay copias rotativas generadas en la carpeta <code>backups/</code>. Se generarán automáticamente al editar.</div>';
    return;
  }

  let html = `
    <div class="space-y-1.5 max-h-40 overflow-y-auto">
      <div class="font-bold text-slate-700 text-[11px] mb-1">Copias de seguridad disponibles en tu Mac (${backups.length}):</div>
  `;
  backups.slice(0, 8).forEach(b => {
    html += `
      <div class="flex items-center justify-between p-1.5 bg-white rounded border border-slate-200 text-[11px]">
        <div class="overflow-hidden mr-2">
          <strong class="text-slate-800 block truncate">${b.filename}</strong>
          <span class="text-[10px] text-slate-400">${new Date(b.createdAt).toLocaleString()} · ${b.sizeKB} KB</span>
        </div>
        <button onclick="window.restaurarCopiaSeguridad('${b.filename}')" class="px-2 py-0.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 font-bold rounded text-[10px] flex-shrink-0 cursor-pointer">
          Restaurar
        </button>
      </div>
    `;
  });
  html += '</div>';
  container.innerHTML = html;
};

// Cargar libro de trazabilidad y auditoría (Decreto 1072)
window.cargarListaAuditoria = async function() {
  const container = document.getElementById('contenedor-detalle-respaldos');
  if (!container) return;
  container.innerHTML = '<div class="text-center py-2 text-indigo-600 font-semibold">Consultando libro de trazabilidad (data/audit_log.jsonl)...</div>';

  const trail = await store.getAuditTrail();
  if (!trail || trail.length === 0) {
    container.innerHTML = '<div class="text-slate-500 py-1">Sin entradas registradas aún en el log de auditoría.</div>';
    return;
  }

  let html = `
    <div class="space-y-1.5 max-h-40 overflow-y-auto">
      <div class="font-bold text-slate-700 text-[11px] mb-1">Últimos eventos registrados legalmente (${trail.length}):</div>
  `;
  trail.slice(0, 6).forEach(t => {
    html += `
      <div class="p-1.5 bg-white rounded border border-slate-200 text-[11px]">
        <div class="flex justify-between items-center">
          <span class="font-black text-indigo-700 text-[10px]">${t.action}</span>
          <span class="text-[10px] text-slate-400">${new Date(t.timestamp).toLocaleTimeString()}</span>
        </div>
        <p class="text-[10px] text-slate-600 mt-0.5">Empresa: <strong>${t.empresaActiva || 'Ladrillos Ochoa Ltda.'}</strong> · Bytes: ${t.bytes} · Evaluaciones: ${t.totalEvaluaciones || 0}</p>
      </div>
    `;
  });
  html += '</div>';
  container.innerHTML = html;
};

// Restaurar copia de seguridad desde el modal
window.restaurarCopiaSeguridad = async function(filename) {
  if (confirm(`¿Deseas restaurar la información desde la copia de seguridad "${filename}"? Esta acción reemplazará los datos actuales por los de este punto en el tiempo.`)) {
    const ok = await store.restaurarDesdeBackup(filename);
    if (ok) {
      alert(`✓ Datos restaurados exitosamente desde "${filename}". La plataforma se actualizará de inmediato.`);
      window.location.reload();
    } else {
      alert("No se pudo restaurar la copia de seguridad seleccionada.");
    }
  }
};

// Soporte PWA: Instalación de Aplicación Móvil
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  window.deferredInstallPrompt = e;
  const btn = document.getElementById('btn-install-pwa');
  if (btn) btn.classList.remove('hidden');
});

window.instalarPwaDoctorPyme = async function() {
  if (window.deferredInstallPrompt) {
    window.deferredInstallPrompt.prompt();
    const { outcome } = await window.deferredInstallPrompt.userChoice;
    console.log(`Respuesta de instalación PWA: ${outcome}`);
    window.deferredInstallPrompt = null;
  } else {
    alert("Para instalar Doctor Pyme en tu celular:\n\n• En Android (Chrome): Toca el menú de 3 puntos (⋮) y selecciona 'Instalar aplicación' o 'Agregar a la pantalla principal'.\n• En iPhone (Safari): Toca el botón Compartir (cuadrado con flecha hacia arriba) y selecciona 'Agregar al inicio'.");
  }
};

if (document.readyState === 'loading') {
  window.addEventListener('DOMContentLoaded', initApp);
} else {
  initApp();
}
