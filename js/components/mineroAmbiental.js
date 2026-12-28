// =============================================================================
// MÓDULO MINERO AMBIENTAL (FBM - ANM COLOMBIA & RESPEL - IDEAM)
// 4 Vistas: Explotación, Personal, Contable y RESPEL
// Persistencia 100% en servidor vía REST API (/api/tenants/:id/minero-ambiental)
// =============================================================================
import { store } from '../store.js';
import { auth } from '../auth.js';
import { validateFileClient, optimizeImageClient, readFileAsDataUrl, showOptimizationFeedback } from '../services/fileOptimizer.js';
import { openRespelSgaLabelModal } from './respelSgaLabel.js';

const MONTHS = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
const MONTHS_FULL = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];

const SUSPENSION_CAUSES = [
  ['NINGUNA', 'Ninguna'],
  ['NO_APLICA', 'No aplica'],
  ['ACCIDENTE_MINERO', 'Accidente minero'],
  ['CARENCIA_MANO_OBRA', 'Carencia de mano de obra'],
  ['CONDICIONES_MERCADO', 'Condiciones del mercado'],
  ['DISOLUCION_PERSONA_JURIDICA', 'Disolución persona jurídica'],
  ['HUELGA_CONTRATO_MINERO', 'Huelga o conflicto laboral'],
  ['INCAPACIDAD_FINANCIERA', 'Incapacidad financiera'],
  ['ORDEN_PUBLICO', 'Orden público'],
  ['ORDENADA_AUTORIDAD_AMBIENTAL', 'Ordenada por autoridad ambiental'],
  ['ORDENADA_AUTORIDAD_MINERA', 'Ordenada por autoridad minera']
];

const RECURSOS_CATEGORIES = [
  { code: 'CARBON_MINERAL', label: 'Carbón mineral', unit: 'Toneladas' },
  { code: 'ACPM', label: 'ACPM', unit: 'Galones' },
  { code: 'GASOLINA', label: 'Gasolina', unit: 'Galones' },
  { code: 'ENERGIA_ELECTRICA', label: 'Energía eléctrica', unit: 'kW' },
  { code: 'GAS_NATURAL', label: 'Gas natural', unit: 'm³' },
  { code: 'AGUA', label: 'Agua', unit: 'm³' },
  { code: 'CONSTRUCCION_MANTENIMIENTO', label: 'Construcción y mantenimiento (Hoja B.3)', unit: 'Obra' }
];

const SST_CATEGORIES = [
  { code: 'DOTACION', label: 'Dotación', unit: 'Unidades' },
  { code: 'EPP', label: 'EPP', unit: 'Unidades' },
  { code: 'PLAN_EMERGENCIAS', label: 'Plan de emergencias', unit: 'Servicio' },
  { code: 'SENALIZACION', label: 'Señalización', unit: 'Unidades' },
  { code: 'EXAMENES_MEDICOS', label: 'Exámenes médicos', unit: 'Exámenes' },
  { code: 'CAPACITACION_CERTIFICACIONES', label: 'Capacitación y certificaciones', unit: 'Sesiones' },
  { code: 'MEDICIONES_HIGIENICAS_AMBIENTALES', label: 'Mediciones higiénicas y ambientales', unit: 'Estudio' },
  { code: 'MANTENIMIENTO_EQUIPOS_SEGURIDAD', label: 'Mantenimiento equipos de seguridad', unit: 'Servicio' },
  { code: 'ASESORIA_AUDITORIA_SST', label: 'Asesoría y auditoría SG-SST', unit: 'Servicio' },
  { code: 'MEDICINA_PREVENTIVA_PVE', label: 'Medicina preventiva y PVE', unit: 'Servicio' },
  { code: 'INSUMOS_SEGURIDAD_INDUSTRIAL', label: 'Insumos de seguridad industrial', unit: 'Unidades' },
  { code: 'OTROS_SST', label: 'Otros SST', unit: 'Unidades' }
];

const ABSENCE_TYPES = [
  ['INCAPACIDAD_GENERAL', 'Incapacidad general'],
  ['INCAPACIDAD_ENFERMEDAD_LABORAL', 'Incapacidad enfermedad laboral'],
  ['INCAPACIDAD_ACCIDENTE_TRABAJO', 'Incapacidad accidente de trabajo'],
  ['AUSENCIA_TRABAJADOR', 'Ausencia de trabajador']
];

const PAYROLL_AREAS = [
  ['EXPLOTACION', 'Explotación'],
  ['OPERACION', 'Operación'],
  ['MANTENIMIENTO', 'Mantenimiento'],
  ['ADMINISTRACION', 'Administración']
];

const PAYROLL_GENDERS = [
  ['HOMBRE', 'Hombre'],
  ['MUJER', 'Mujer']
];

const PAYROLL_CONTRACTS = [
  ['PERMANENTE', 'Permanente'],
  ['TEMPORAL', 'Temporal'],
  ['CONTRATISTA_EXTERNO', 'Contratista externo'],
  ['SENA_LECTIVA', 'SENA Lectiva'],
  ['SENA_PRODUCTIVA', 'SENA Productiva']
];

const PAYROLL_ROLE_GROUPS = [
  ['OPERARIO_OBRERO', 'Operario / Obrero'],
  ['DIRECTIVO_ADMINISTRATIVO', 'Directivo / Administrativo']
];

const PAYROLL_ORIGINS = [
  ['', 'Sin especificar'],
  ['BOGOTA_DC', 'Bogotá D.C.'],
  ['OTROS_MUN_CUNDINAMARCA', 'Otros mun. Cundinamarca'],
  ['OTROS_DEPARTAMENTOS', 'Otros departamentos'],
  ['EXTRANJERO', 'Extranjero']
];

const state = {
  year: null,
  month: new Date().getMonth() + 1,
  userSelectedYear: false,
  contableTab: 'RECURSOS_COMBUSTIBLE',
  respelView: 'month', // 'month' | 'annual'
  respelMetric: 'weight_kg', // 'weight_kg' | 'volume_m3' | 'quantity_generated'
  respelFilterCat: 'ALL',
  personalSearch: '',
  personalAreaFilter: 'ALL'
};

function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function fmtNum(v, decimals = 2) {
  const n = Number(v || 0);
  return new Intl.NumberFormat('es-CO', { minimumFractionDigits: decimals, maximumFractionDigits: decimals }).format(n);
}

function fmtInt(v) {
  return new Intl.NumberFormat('es-CO', { maximumFractionDigits: 0 }).format(Number(v || 0));
}

function fmtCOP(v) {
  return new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 }).format(Number(v || 0));
}

function notify(msg, type = 'success') {
  if (typeof window.mostrarNotificacion === 'function') {
    window.mostrarNotificacion(msg, type);
  }
}

function getApiBase(tenantId) {
  const path = window.location?.pathname || '';
  const prefix = path.startsWith('/sst') ? '/sst/api' : '/api';
  return `${prefix}/tenants/${encodeURIComponent(tenantId)}/minero-ambiental`;
}

function getHeaders(extra = {}) {
  const base = auth.getAuthHeaders ? auth.getAuthHeaders(extra) : { ...extra };
  if (auth.isDemo && auth.isDemo()) {
    base['X-Demo-Mode'] = 'true';
  }
  return base;
}

async function apiFetch(tenantId, subpath, opts = {}) {
  const headers = getHeaders(opts.headers || {});
  if (opts.body && typeof opts.body === 'object' && !(opts.body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(opts.body);
  }
  const resp = await fetch(`${getApiBase(tenantId)}${subpath}`, { ...opts, headers });
  const data = await resp.json().catch(() => ({ ok: false, error: `Error HTTP ${resp.status}` }));
  if (!resp.ok || data.ok === false) {
    throw new Error(data.error || `Error HTTP ${resp.status}`);
  }
  return data;
}

async function readFileAsBase64(file) {
  const meta = await validateFileClient(file);
  if (meta.isImage || meta.isSvg) {
    try {
      const opt = await optimizeImageClient(file, 'evidence');
      showOptimizationFeedback({
        ok: true,
        feedback_text: `Optimizado cliente: ${Math.round(opt.originalBytes / 1024)} KB → ${Math.round(opt.compressedBytes / 1024)} KB (-${Math.round(opt.savingsPct)}%)`
      });
      return opt.dataUrl;
    } catch {
      return readFileAsDataUrl(file);
    }
  }
  return readFileAsDataUrl(file);
}

function getActiveYear() {
  const storeYr = parseInt(store.getAnioActivo?.() || new Date().getFullYear(), 10);
  if (Number.isFinite(storeYr)) {
    state.year = storeYr;
  } else if (!state.year) {
    state.year = new Date().getFullYear();
  }
  return state.year;
}

function overviewHasAnyData(overview) {
  if (!overview) return false;
  if ((overview.completed_blocks || 0) > 0) return true;
  if (Array.isArray(overview.months)) {
    return overview.months.some((m) => m && m.overall && m.overall !== 'empty');
  }
  return false;
}

async function resolveMineroYearIfEmpty(tenantId, year, overview) {
  const currentYear = new Date().getFullYear();
  if (state.userSelectedYear || window._dpUserSelectedYear || year >= currentYear || overviewHasAnyData(overview)) {
    return null;
  }
  try {
    const currentOverview = await apiFetch(tenantId, `/${currentYear}/overview`);
    if (overviewHasAnyData(currentOverview)) {
      state.year = currentYear;
      if (store.setAnioActivo) store.setAnioActivo(String(currentYear), { silent: true });
      if (typeof window.actualizarSelectorAnioCabecera === 'function') window.actualizarSelectorAnioCabecera();
      return { year: currentYear, overview: currentOverview };
    }
  } catch { /* keep current year */ }
  return null;
}

function resolveTenantForModule(container, renderCb) {
  const activeId = store.getEmpresaActivaId();
  const empresas = store.getEmpresas ? store.getEmpresas() : [];
  const isDemo = auth.isDemo && auth.isDemo();

  if (isDemo) {
    return { id: 'emp-demo', razonSocial: 'Empresa Demo Minera S.A.S.', nit: '900000000-1', has_mining_license: true };
  }

  if (activeId === 'todas') {
    const licensed = empresas.filter((e) => e && e.has_mining_license === true);
    if (licensed.length === 1) {
      store.setEmpresaActivaId(licensed[0].id, { silent: true });
      if (typeof window.actualizarSelectorCabecera === 'function') window.actualizarSelectorCabecera();
      return licensed[0];
    }
    container.innerHTML = `
      <div class="ma-panel">
        <div class="ma-empty">
          <h2 style="margin:0; font-size:1rem; font-weight:600; color:var(--foreground);">Selecciona una empresa con licencia minera</h2>
          <p style="margin:0; max-width:34rem; font-size:0.875rem;">
            El bloque Minero Ambiental registra datos mensuales por empresa. Elige una empresa habilitada para continuar.
          </p>
          <div style="display:flex; flex-wrap:wrap; gap:0.5rem; justify-content:center; margin-top:0.5rem;">
            ${
              licensed.length > 0
                ? licensed.map((e) => `<button type="button" class="ma-btn-primary" data-pick-tenant="${esc(e.id)}">${esc(e.razonSocial)} · NIT ${esc(e.nit || 'N/A')}</button>`).join('')
                : `<a href="#empresas" class="ma-btn-primary">Ir a Empresas y habilitar licencia minera</a>`
            }
          </div>
        </div>
      </div>
    `;
    container.querySelectorAll('[data-pick-tenant]').forEach((btn) => {
      btn.addEventListener('click', () => {
        store.setEmpresaActivaId(btn.getAttribute('data-pick-tenant'), { silent: true });
        if (typeof window.actualizarSelectorCabecera === 'function') window.actualizarSelectorCabecera();
        renderCb(container);
      });
    });
    return null;
  }

  const emp = store.getEmpresaActiva();
  if (!emp) {
    container.innerHTML = `<div class="ma-panel"><div class="ma-empty">No hay empresa activa seleccionada.</div></div>`;
    return null;
  }

  if (emp.has_mining_license !== true) {
    container.innerHTML = `
      <div class="ma-panel">
        <div class="ma-empty">
          <h2 style="margin:0; font-size:1rem; font-weight:600; color:var(--foreground);">Módulo Minero Ambiental no habilitado para ${esc(emp.razonSocial)}</h2>
          <p style="margin:0; max-width:36rem; font-size:0.875rem;">
            Activa el interruptor <strong>"¿La empresa cuenta con Licencia y Permiso de Explotación Minera?"</strong> en la configuración de la empresa para habilitar Explotación, Personal, Contable y RESPEL.
          </p>
          <a href="#empresas" class="ma-btn-primary" style="margin-top:0.5rem;">Configurar empresa</a>
        </div>
      </div>
    `;
    return null;
  }

  return emp;
}

function downloadWithAuth(url, filename) {
  const headers = getHeaders();
  fetch(url, { headers })
    .then(async (resp) => {
      if (!resp.ok) {
        const err = await resp.json().catch(() => ({}));
        throw new Error(err.error || `Error descargando archivo (HTTP ${resp.status})`);
      }
      return resp.blob();
    })
    .then((blob) => {
      const a = document.createElement('a');
      const objUrl = URL.createObjectURL(blob);
      a.href = objUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(objUrl);
    })
    .catch((err) => notify(err.message, 'error'));
}

function renderWorkspaceHeader({ sectionKey, title, subtitle, tenant, overview, onChangePeriod }) {
  const year = getActiveYear();
  const availYears = Array.from(new Set([2025, 2026, 2027, year, ...(store.getAniosDisponibles?.().map((y) => parseInt(y, 10)) || [])]))
    .filter((y) => Number.isFinite(y))
    .sort((a, b) => a - b);

  const exportUrl = `${getApiBase(tenant.id)}/${year}/export-fbm-excel`;
  const empSlug = String(tenant.razonSocial || tenant.id).replace(/[^a-zA-Z0-9_-]+/g, '_');

  const html = `
    <div class="ma-topbar">
      <div class="ma-title-group">
        <h1>${esc(title)}</h1>
        <p>${esc(subtitle)} · <span class="nit">${esc(tenant.razonSocial)} · NIT ${esc(tenant.nit || 'N/A')}</span></p>
      </div>
      <div class="ma-topbar-controls">
        <div class="ma-progress-pill" title="Avance anual FBM y RESPEL (${overview.completed_blocks}/${overview.total_blocks} bloques)">
          <span>Avance FBM ${year}</span>
          <div class="ma-progress-bar"><div class="ma-progress-fill" style="width:${Math.min(100, overview.progress_pct || 0)}%"></div></div>
          <strong class="tabular-nums" style="color:var(--foreground);">${fmtNum(overview.progress_pct || 0, 0)}%</strong>
        </div>
        <select id="ma-year-select" aria-label="Vigencia anual" style="height:2.375rem; padding:0 0.75rem; border:1px solid var(--border); border-radius:var(--radius); background:var(--card); font-size:0.8125rem; font-weight:600; font-variant-numeric:tabular-nums;">
          ${availYears.map((y) => `<option value="${y}" ${y === year ? 'selected' : ''}>Vigencia ${y}</option>`).join('')}
        </select>
        <button type="button" id="ma-btn-export-fbm" class="ma-btn-secondary">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" x2="12" y1="15" y2="3"/></svg>
          Exportar Consolidado FBM + RESPEL (.xlsx)
        </button>
      </div>
    </div>

    <div class="ma-month-ribbon" role="tablist" aria-label="Meses del año ${year}">
      ${overview.months.map((m) => {
        const st = m[sectionKey] || m.overall || 'empty';
        const isActive = m.month === state.month;
        return `
          <button type="button" role="tab" aria-selected="${isActive}" class="ma-month-btn ${isActive ? 'is-active' : ''}" data-ma-month="${m.month}" title="${esc(m.full_name)}: ${st === 'complete' ? 'Completo' : st === 'in_progress' ? 'En proceso' : 'Sin datos'}">
            <span class="ma-dot ${st}" aria-hidden="true"></span>
            <span>${m.label}</span>
          </button>
        `;
      }).join('')}
    </div>
  `;

  return {
    html,
    bind(rootEl) {
      rootEl.querySelector('#ma-year-select')?.addEventListener('change', (e) => {
        state.year = parseInt(e.target.value, 10);
        state.userSelectedYear = true;
        if (store.setAnioActivo) store.setAnioActivo(String(state.year), { silent: true });
        if (typeof window.actualizarSelectorAnioCabecera === 'function') window.actualizarSelectorAnioCabecera();
        onChangePeriod();
      });
      rootEl.querySelectorAll('[data-ma-month]').forEach((btn) => {
        btn.addEventListener('click', () => {
          state.month = parseInt(btn.getAttribute('data-ma-month'), 10);
          onChangePeriod();
        });
      });
      rootEl.querySelector('#ma-btn-export-fbm')?.addEventListener('click', () => {
        downloadWithAuth(exportUrl, `FBM_y_RESPEL_Consolidado_${empSlug}_${year}.xlsx`);
      });
    }
  };
}

function openDrawer({ id, title, bodyHtml, footerHtml, onBind }) {
  document.getElementById(id)?.remove();
  const backdrop = document.createElement('div');
  backdrop.id = id;
  backdrop.className = 'ma-drawer-backdrop';
  backdrop.innerHTML = `
    <div class="ma-drawer" role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <div class="ma-drawer-head">
        <h3>${esc(title)}</h3>
        <button type="button" class="icon-btn" data-close-drawer aria-label="Cerrar panel">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>
        </button>
      </div>
      <div class="ma-drawer-body">${bodyHtml}</div>
      ${footerHtml ? `<div class="ma-drawer-foot">${footerHtml}</div>` : ''}
    </div>
  `;
  document.body.appendChild(backdrop);

  const close = () => {
    document.removeEventListener('keydown', onEsc);
    backdrop.remove();
  };
  const onEsc = (e) => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onEsc);
  backdrop.addEventListener('click', (e) => { if (e.target === backdrop) close(); });
  backdrop.querySelectorAll('[data-close-drawer]').forEach((b) => b.addEventListener('click', close));
  if (onBind) onBind(backdrop, close);
  return { backdrop, close };
}

function beginMineroAsyncRender(container, sectionName, loadingText) {
  const seq = (container._maRenderSeq = (container._maRenderSeq || 0) + 1);
  const existing = container.querySelector('.ma-root');
  if (!existing) {
    container.innerHTML = `<div class="ma-panel"><div class="ma-empty">${loadingText}</div></div>`;
  } else {
    existing.style.transition = 'opacity 120ms ease';
    existing.style.opacity = '0.65';
  }
  return seq;
}

// =============================================================================
// MENÚ 1: EXPLOTACIÓN (PRODUCCIÓN MINERA Y FBM HOJAS C.1 / B.6)
// =============================================================================
export async function renderMineroExplotacion(container) {
  const tenant = resolveTenantForModule(container, renderMineroExplotacion);
  if (!tenant) return;
  let year = getActiveYear();

  const renderSeq = beginMineroAsyncRender(container, 'explotacion', 'Cargando módulo de Explotación...');

  try {
    let [overview, data] = await Promise.all([
      apiFetch(tenant.id, `/${year}/overview`),
      apiFetch(tenant.id, `/${year}/explotacion`)
    ]);
    if (container._maRenderSeq !== renderSeq) return;

    const fallback = await resolveMineroYearIfEmpty(tenant.id, year, overview);
    if (container._maRenderSeq !== renderSeq) return;
    if (fallback) {
      year = fallback.year;
      overview = fallback.overview;
      data = await apiFetch(tenant.id, `/${year}/explotacion`);
      if (container._maRenderSeq !== renderSeq) return;
    }

    const current = data.months.find((m) => m.period_month === state.month) || data.months[0];
    const mTotal = Number(current.total_raw_clay_tons || 0);
    const mSold = Number(current.raw_clay_sold_tons || 0);
    const mProd = Number(current.raw_clay_production_tons || 0);
    const mSterile = Number(current.sterile_volume_m3 || 0);

    const aTotal = Number(data.totals.total_tons || 0);
    const aSold = Number(data.totals.sold_tons || 0);
    const aProd = Number(data.totals.production_tons || 0);
    const aSterile = Number(data.totals.sterile_m3 || 0);
    const pctSold = mTotal > 0 ? (mSold / mTotal) * 100 : (aTotal > 0 ? (aSold / aTotal) * 100 : 0);
    const pctProd = mTotal > 0 ? (mProd / mTotal) * 100 : (aTotal > 0 ? (aProd / aTotal) * 100 : 0);

    const header = renderWorkspaceHeader({
      sectionKey: 'explotacion',
      title: 'Explotación',
      subtitle: 'Registro mensual de arcilla cruda, volumen estéril y cierre anual FBM (Hojas C.1 y B.6)',
      tenant,
      overview,
      onChangePeriod: () => renderMineroExplotacion(container)
    });

    const quarters = [
      { label: 'Trimestre I (Ene–Mar)', range: [1, 2, 3] },
      { label: 'Trimestre II (Abr–Jun)', range: [4, 5, 6] },
      { label: 'Trimestre III (Jul–Sep)', range: [7, 8, 9] },
      { label: 'Trimestre IV (Oct–Dic)', range: [10, 11, 12] }
    ];

    const tableRowsHtml = quarters.map((q) => {
      const qRows = q.range.map((mIdx) => data.months.find((x) => x.period_month === mIdx));
      const qSold = qRows.reduce((s, r) => s + Number(r.raw_clay_sold_tons || 0), 0);
      const qProd = qRows.reduce((s, r) => s + Number(r.raw_clay_production_tons || 0), 0);
      const qTot = qRows.reduce((s, r) => s + Number(r.total_raw_clay_tons || 0), 0);
      const qSte = qRows.reduce((s, r) => s + Number(r.sterile_volume_m3 || 0), 0);
      const qBen = qRows.reduce((s, r) => s + Number(r.benefit_production_tons || 0), 0);
      const qTra = qRows.reduce((s, r) => s + Number(r.transformation_production_tons || 0), 0);

      return qRows.map((r) => `
        <tr data-edit-exp-month="${r.period_month}" style="cursor:pointer; ${r.period_month === state.month ? 'background:var(--primary-soft);' : ''}">
          <td><strong>${MONTHS_FULL[r.period_month - 1]}</strong></td>
          <td class="num">${fmtNum(r.raw_clay_sold_tons)}</td>
          <td class="num">${fmtNum(r.raw_clay_production_tons)}</td>
          <td class="num"><strong>${fmtNum(r.total_raw_clay_tons)}</strong></td>
          <td class="num">${fmtNum(r.sterile_volume_m3)}</td>
          <td class="num">${r.benefit_production_tons != null ? fmtNum(r.benefit_production_tons) : '—'}</td>
          <td class="num">${r.transformation_production_tons != null ? fmtNum(r.transformation_production_tons) : '—'}</td>
        </tr>
      `).join('') + `
        <tr class="is-subtotal">
          <td>Subtotal ${q.label}</td>
          <td class="num">${fmtNum(qSold)}</td>
          <td class="num">${fmtNum(qProd)}</td>
          <td class="num">${fmtNum(qTot)}</td>
          <td class="num">${fmtNum(qSte)}</td>
          <td class="num">${fmtNum(qBen)}</td>
          <td class="num">${fmtNum(qTra)}</td>
        </tr>
      `;
    }).join('');

    container.innerHTML = `
      <div class="ma-root" data-ma-section="explotacion">
        ${header.html}

        <div class="ma-kpi-grid">
          <div class="ma-kpi">
            <div class="ma-kpi-label">Total arcilla cruda (${MONTHS[state.month - 1]})</div>
            <div class="ma-kpi-value">${fmtNum(mTotal)} Ton</div>
            <div class="ma-kpi-sub">Acumulado ${year}: ${fmtNum(aTotal)} Ton</div>
          </div>
          <div class="ma-kpi">
            <div class="ma-kpi-label">Arcilla cruda vendida (${MONTHS[state.month - 1]})</div>
            <div class="ma-kpi-value">${fmtNum(mSold)} Ton</div>
            <div class="ma-kpi-sub">${fmtNum(pctSold, 1)}% · Anual: ${fmtNum(aSold)} Ton</div>
          </div>
          <div class="ma-kpi">
            <div class="ma-kpi-label">Arcilla proceso productivo (${MONTHS[state.month - 1]})</div>
            <div class="ma-kpi-value">${fmtNum(mProd)} Ton</div>
            <div class="ma-kpi-sub">${fmtNum(pctProd, 1)}% · Anual: ${fmtNum(aProd)} Ton</div>
          </div>
          <div class="ma-kpi">
            <div class="ma-kpi-label">Volumen estéril removido (${MONTHS[state.month - 1]})</div>
            <div class="ma-kpi-value">${fmtNum(mSterile)} m³</div>
            <div class="ma-kpi-sub">Acumulado ${year}: ${fmtNum(aSterile)} m³</div>
          </div>
        </div>

        <div class="ma-panel">
          <div class="ma-panel-head">
            <h2>Registro mensual · ${MONTHS_FULL[state.month - 1]} ${year}</h2>
            <button type="button" id="ma-btn-cierre-anual" class="ma-btn-secondary">Cierre Anual FBM (Patios y Capacidad)</button>
          </div>
          <form id="ma-form-explotacion" class="ma-panel-body">
            <div class="ma-form-grid-3">
              <div class="ma-field">
                <label for="exp-sold">Arcilla cruda vendida (Toneladas)</label>
                <input id="exp-sold" type="number" step="0.01" min="0" value="${Number(current.raw_clay_sold_tons || 0)}" required>
              </div>
              <div class="ma-field">
                <label for="exp-prod">Arcilla explotada para proceso productivo (Toneladas)</label>
                <input id="exp-prod" type="number" step="0.01" min="0" value="${Number(current.raw_clay_production_tons || 0)}" required>
              </div>
              <div class="ma-field">
                <label>Total arcilla cruda explotada (calculado)</label>
                <div id="exp-total-preview" style="min-height:2.5rem; display:flex; align-items:center; justify-content:flex-end; padding:0 0.75rem; border:1px solid var(--border); border-radius:var(--radius); background:var(--background); font-weight:700; font-variant-numeric:tabular-nums; color:var(--primary);">
                  ${fmtNum(mTotal)} Ton
                </div>
              </div>
            </div>

            <details class="ma-details" ${(mSterile > 0 || current.benefit_production_tons != null || current.transformation_production_tons != null) ? 'open' : ''}>
              <summary>
                <span>Complemento Técnico FBM (Volumen estéril Hoja B.6, Beneficio y Transformación Hoja C.1)</span>
                <span class="ma-hint">Opcional</span>
              </summary>
              <div class="ma-details-body">
                <div class="ma-form-grid-3">
                  <div class="ma-field">
                    <label for="exp-sterile">Volumen estéril removido (m³)</label>
                    <input id="exp-sterile" type="number" step="0.01" min="0" value="${Number(current.sterile_volume_m3 || 0)}">
                  </div>
                  <div class="ma-field">
                    <label for="exp-benefit">Beneficio extrusora / prensa (Ton)</label>
                    <input id="exp-benefit" type="number" step="0.01" min="0" placeholder="Opcional" value="${current.benefit_production_tons ?? ''}">
                  </div>
                  <div class="ma-field">
                    <label for="exp-transf">Transformación horno (Ton)</label>
                    <input id="exp-transf" type="number" step="0.01" min="0" placeholder="Opcional" value="${current.transformation_production_tons ?? ''}">
                  </div>
                </div>
                <div class="ma-field" style="margin-top:0.875rem;">
                  <label for="exp-obs">Observaciones operativas</label>
                  <textarea id="exp-obs" rows="2" placeholder="Notas técnicas del frente de explotación o planta...">${esc(current.observations || '')}</textarea>
                </div>
              </div>
            </details>

            <div style="display:flex; justify-content:flex-end; margin-top:1rem;">
              <button type="submit" class="ma-btn-primary">Guardar Mes</button>
            </div>
          </form>
        </div>

        <div class="ma-panel">
          <div class="ma-panel-head">
            <h2>Consolidado anual ${year} por mes y trimestre</h2>
            <span class="ma-hint">Haz clic en cualquier mes para editarlo</span>
          </div>
          <div class="ma-table-wrap">
            <table class="ma-table">
              <thead>
                <tr>
                  <th>Periodo</th>
                  <th class="num">Arcilla vendida (Ton)</th>
                  <th class="num">Arcilla proceso (Ton)</th>
                  <th class="num">Total arcilla (Ton)</th>
                  <th class="num">Estéril (m³)</th>
                  <th class="num">Beneficio (Ton)</th>
                  <th class="num">Transformación (Ton)</th>
                </tr>
              </thead>
              <tbody>
                ${tableRowsHtml}
                <tr class="is-total">
                  <td>TOTAL ANUAL ${year}</td>
                  <td class="num">${fmtNum(aSold)}</td>
                  <td class="num">${fmtNum(aProd)}</td>
                  <td class="num">${fmtNum(aTotal)}</td>
                  <td class="num">${fmtNum(aSterile)}</td>
                  <td class="num">${fmtNum(data.months.reduce((s, r) => s + Number(r.benefit_production_tons || 0), 0))}</td>
                  <td class="num">${fmtNum(data.months.reduce((s, r) => s + Number(r.transformation_production_tons || 0), 0))}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </div>
    `;

    header.bind(container);

    const soldInput = container.querySelector('#exp-sold');
    const prodInput = container.querySelector('#exp-prod');
    const totalPreview = container.querySelector('#exp-total-preview');
    const updateTotal = () => {
      const sum = (parseFloat(soldInput.value) || 0) + (parseFloat(prodInput.value) || 0);
      totalPreview.textContent = `${fmtNum(sum)} Ton`;
    };
    soldInput.addEventListener('input', updateTotal);
    prodInput.addEventListener('input', updateTotal);

    container.querySelector('#ma-form-explotacion').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await apiFetch(tenant.id, `/${year}/explotacion/${state.month}`, {
          method: 'PUT',
          body: {
            raw_clay_sold_tons: parseFloat(soldInput.value) || 0,
            raw_clay_production_tons: parseFloat(prodInput.value) || 0,
            sterile_volume_m3: parseFloat(container.querySelector('#exp-sterile').value) || 0,
            benefit_production_tons: container.querySelector('#exp-benefit').value,
            transformation_production_tons: container.querySelector('#exp-transf').value,
            observations: container.querySelector('#exp-obs').value
          }
        });
        notify(`Explotación de ${MONTHS_FULL[state.month - 1]} ${year} guardada en servidor.`);
        renderMineroExplotacion(container);
      } catch (err) {
        notify(err.message, 'error');
      }
    });

    container.querySelectorAll('[data-edit-exp-month]').forEach((tr) => {
      tr.addEventListener('click', () => {
        state.month = parseInt(tr.getAttribute('data-edit-exp-month'), 10);
        renderMineroExplotacion(container);
      });
    });

    container.querySelector('#ma-btn-cierre-anual').addEventListener('click', () => {
      const m = data.annual_metadata || {};
      openDrawer({
        id: 'ma-drawer-cierre-fbm',
        title: `Cierre Anual FBM ${year} (Hojas C.1 y B.3)`,
        bodyHtml: `
          <form id="ma-form-meta" style="display:flex; flex-direction:column; gap:1rem;">
            <div class="ma-form-grid">
              <div class="ma-field"><label>Acopio inicial arcilla (Ton)</label><input id="meta-ini-clay" type="number" step="0.01" value="${m.initial_clay_stockpile_tons ?? 0}"></div>
              <div class="ma-field"><label>Acopio final arcilla (Ton)</label><input id="meta-fin-clay" type="number" step="0.01" value="${m.final_clay_stockpile_tons ?? 0}"></div>
              <div class="ma-field"><label>Inv. inicial beneficio (Ton)</label><input id="meta-ini-ben" type="number" step="0.01" value="${m.benefit_initial_inv_tons ?? 0}"></div>
              <div class="ma-field"><label>Inv. final beneficio (Ton)</label><input id="meta-fin-ben" type="number" step="0.01" value="${m.benefit_final_inv_tons ?? 0}"></div>
              <div class="ma-field"><label>Inv. inicial transformación (Ton)</label><input id="meta-ini-tra" type="number" step="0.01" value="${m.transformation_initial_inv_tons ?? 0}"></div>
              <div class="ma-field"><label>Inv. final transformación (Ton)</label><input id="meta-fin-tra" type="number" step="0.01" value="${m.transformation_final_inv_tons ?? 0}"></div>
              <div class="ma-field"><label>Capacidad máx. mensual planta (Ton)</label><input id="meta-cap" type="number" step="0.01" value="${m.max_monthly_plant_capacity_tons ?? 0}"></div>
              <div class="ma-field"><label>Precio promedio venta ($ COP / Ton)</label><input id="meta-price" type="number" step="0.01" value="${m.avg_unit_sale_price ?? 0}"></div>
            </div>
            <div class="ma-field">
              <label>Empresas compradoras de arcilla</label>
              <textarea id="meta-buyers" rows="2" placeholder="Razón social y NIT de compradores principales">${esc(m.clay_buyer_companies || '')}</textarea>
            </div>
            <div class="ma-field">
              <label>Cumplimiento obras construcción y montaje (Escala 1–10, Hoja B.3)</label>
              <input id="meta-score" type="number" min="1" max="10" placeholder="1 a 10" value="${m.construction_goal_score_1_10 ?? ''}">
            </div>
          </form>
        `,
        footerHtml: `
          <button type="button" class="ma-btn-secondary" data-close-drawer>Cancelar</button>
          <button type="button" id="ma-save-meta" class="ma-btn-primary">Guardar Cierre Anual</button>
        `,
        onBind(backdrop, close) {
          backdrop.querySelector('#ma-save-meta').addEventListener('click', async () => {
            try {
              await apiFetch(tenant.id, `/${year}/metadata`, {
                method: 'PUT',
                body: {
                  initial_clay_stockpile_tons: parseFloat(backdrop.querySelector('#meta-ini-clay').value) || 0,
                  final_clay_stockpile_tons: parseFloat(backdrop.querySelector('#meta-fin-clay').value) || 0,
                  benefit_initial_inv_tons: parseFloat(backdrop.querySelector('#meta-ini-ben').value) || 0,
                  benefit_final_inv_tons: parseFloat(backdrop.querySelector('#meta-fin-ben').value) || 0,
                  transformation_initial_inv_tons: parseFloat(backdrop.querySelector('#meta-ini-tra').value) || 0,
                  transformation_final_inv_tons: parseFloat(backdrop.querySelector('#meta-fin-tra').value) || 0,
                  max_monthly_plant_capacity_tons: parseFloat(backdrop.querySelector('#meta-cap').value) || 0,
                  avg_unit_sale_price: parseFloat(backdrop.querySelector('#meta-price').value) || 0,
                  clay_buyer_companies: backdrop.querySelector('#meta-buyers').value,
                  construction_goal_score_1_10: backdrop.querySelector('#meta-score').value
                }
              });
              close();
              notify(`Cierre anual FBM ${year} guardado.`);
              renderMineroExplotacion(container);
            } catch (err) {
              notify(err.message, 'error');
            }
          });
        }
      });
    });
  } catch (err) {
    container.innerHTML = `<div class="ma-panel"><div class="ma-empty">${esc(err.message)}</div></div>`;
  }
}

// =============================================================================
// MENÚ 2: PERSONAL (CSV NÓMINA, PILA + CONTRATISTAS, AUSENCIAS Y ACCIDENTALIDAD)
// =============================================================================
export async function renderMineroPersonal(container) {
  const tenant = resolveTenantForModule(container, renderMineroPersonal);
  if (!tenant) return;
  let year = getActiveYear();

  const renderSeq = beginMineroAsyncRender(container, 'personal', 'Cargando módulo de Personal...');

  try {
    let [overview, data] = await Promise.all([
      apiFetch(tenant.id, `/${year}/overview`),
      apiFetch(tenant.id, `/${year}/personal/${state.month}`)
    ]);
    if (container._maRenderSeq !== renderSeq) return;

    const fallback = await resolveMineroYearIfEmpty(tenant.id, year, overview);
    if (container._maRenderSeq !== renderSeq) return;
    if (fallback) {
      year = fallback.year;
      overview = fallback.overview;
      data = await apiFetch(tenant.id, `/${year}/personal/${state.month}`);
      if (container._maRenderSeq !== renderSeq) return;
    }

    const header = renderWorkspaceHeader({
      sectionKey: 'personal',
      title: 'Personal',
      subtitle: 'Nómina mensual por área y género, cruce PILA + contratistas, ausencias e incapacidades (Hojas D, E y F)',
      tenant,
      overview,
      onChangePeriod: () => renderMineroPersonal(container)
    });

    const sum = data.summary || {};
    const pc = data.pila_check || { payroll_count: 0, contractors_count: 0, total_active_personnel: 0, matched: false };
    const totalIncapDays = (data.absences || []).reduce((s, a) => s + Number(a.days_absent || 0), 0);

    const areaLabels = {
      EXPLOTACION: 'Explotación',
      OPERACION: 'Operación',
      MANTENIMIENTO: 'Mantenimiento',
      ADMINISTRACION: 'Administración'
    };
    const absLabels = Object.fromEntries(ABSENCE_TYPES);

    container.innerHTML = `
      <div class="ma-root" data-ma-section="personal">
        ${header.html}

        <div class="ma-kpi-grid">
          <div class="ma-kpi">
            <div class="ma-kpi-label">Nómina cargada (${MONTHS[state.month - 1]})</div>
            <div class="ma-kpi-value">${fmtInt(pc.payroll_count)}</div>
            <div class="ma-kpi-sub">${data.imports.length} cargue(s) CSV en el mes</div>
          </div>
          <div class="ma-kpi">
            <div class="ma-kpi-label">Contratistas activos</div>
            <div class="ma-kpi-value">${fmtInt(pc.contractors_count)}</div>
            <div class="ma-kpi-sub">Total personal activo: ${fmtInt(pc.total_active_personnel)}</div>
          </div>
          <div class="ma-kpi">
            <div class="ma-kpi-label">Cuadre seguridad social (PILA)</div>
            <div class="ma-kpi-value" style="font-size:1rem; margin-top:0.45rem;">
              <span class="ma-badge ${pc.matched ? 'ok' : (pc.payroll_count > 0 ? 'warn' : 'neutral')}">
                ${pc.matched ? 'Cuadrado con PILA' : (pc.payroll_count > 0 ? 'Diferencia detectada' : 'Sin nómina cargada')}
              </span>
            </div>
            <div class="ma-kpi-sub">Esperados PILA: ${fmtInt(pc.expected_pila || 0)}</div>
          </div>
          <div class="ma-kpi">
            <div class="ma-kpi-label">Días de ausencias / incapacidades</div>
            <div class="ma-kpi-value">${fmtNum(totalIncapDays, 1)}</div>
            <div class="ma-kpi-sub">${data.absences.length} registro(s) en ${MONTHS[state.month - 1]}</div>
          </div>
        </div>

        <!-- PASO 1: CARGUE CSV Y MATRIZ POR ÁREA Y GÉNERO -->
        <div class="ma-panel">
          <div class="ma-panel-head">
            <h2>1. Nómina mensual (${MONTHS_FULL[state.month - 1]} ${year})</h2>
            <div style="display:flex; flex-wrap:wrap; gap:0.5rem;">
              <button type="button" id="ma-btn-csv-template" class="ma-btn-secondary">Descargar Plantilla CSV Oficial</button>
              <button type="button" id="ma-btn-copy-prev" class="ma-btn-secondary">Copiar nómina del mes anterior</button>
              <label class="ma-btn-primary" style="cursor:pointer;">
                + Cargar Nómina CSV
                <input type="file" id="ma-input-csv" accept=".csv,.txt" class="hidden">
              </label>
            </div>
          </div>
          <div class="ma-panel-body" style="display:flex; flex-direction:column; gap:1rem;">
            <div id="ma-csv-dropzone" class="ma-dropzone">
              <strong style="font-size:0.875rem; color:var(--foreground);">Arrastra aquí tu archivo CSV de nómina o haz clic para seleccionarlo</strong>
              <p class="ma-hint" style="margin:0.25rem 0 0;">Columnas base: Trabajador, Identificacion, Area (Explotacion, Operacion, Mantenimiento, Administracion), Genero, Tipo_Vinculacion, Grupo_Cargo, Procedencia.</p>
            </div>

            <div class="ma-table-wrap">
              <table class="ma-table">
                <thead>
                  <tr>
                    <th>Área minera / operativa</th>
                    <th class="num">Hombres</th>
                    <th class="num">Mujeres</th>
                    <th class="num">Total activos</th>
                  </tr>
                </thead>
                <tbody>
                  ${data.matrix.map((row) => `
                    <tr>
                      <td>${areaLabels[row.area] || row.area}</td>
                      <td class="num">${fmtInt(row.hombres)}</td>
                      <td class="num">${fmtInt(row.mujeres)}</td>
                      <td class="num"><strong>${fmtInt(row.total)}</strong></td>
                    </tr>
                  `).join('')}
                  <tr class="is-total">
                    <td>TOTAL PERSONAL EN NÓMINA</td>
                    <td class="num">${fmtInt(data.matrix.reduce((s, r) => s + r.hombres, 0))}</td>
                    <td class="num">${fmtInt(data.matrix.reduce((s, r) => s + r.mujeres, 0))}</td>
                    <td class="num">${fmtInt(pc.payroll_count)}</td>
                  </tr>
                </tbody>
              </table>
            </div>

            <!-- LISTADO DETALLADO EDITABLE DE NÓMINA CARGADA -->
            <div style="border-top:1px solid var(--border); padding-top:1rem; display:flex; flex-direction:column; gap:0.75rem;">
              <div style="display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:0.5rem;">
                <div>
                  <h3 style="margin:0; font-size:0.9375rem; font-weight:600; color:var(--foreground);">
                    Listado detallado de personal cargado (<span id="ma-emp-count-label">${fmtInt(data.employees.length)}</span>)
                  </h3>
                  <p class="ma-hint" style="margin:0.15rem 0 0;">Visualiza, edita o elimina registros individuales cargados por CSV, o agrega trabajadores manualmente.</p>
                </div>
                <div style="display:flex; flex-wrap:wrap; gap:0.5rem;">
                  <button type="button" id="ma-btn-add-emp" class="ma-btn-secondary">+ Agregar trabajador</button>
                  ${data.employees.length > 0 ? `<button type="button" id="ma-btn-export-emp-csv" class="ma-btn-secondary">Exportar CSV actual</button>` : ''}
                  ${data.employees.length > 0 ? `<button type="button" id="ma-btn-clear-payroll" class="ma-btn-danger-ghost">Vaciar nómina del mes</button>` : ''}
                </div>
              </div>

              ${
                data.employees.length === 0
                  ? `<div class="ma-empty" style="padding:1rem;">Aún no hay trabajadores cargados en ${MONTHS_FULL[state.month - 1]} ${year}. Importa un archivo CSV o agrega trabajadores manualmente.</div>`
                  : `
                    <div style="display:flex; flex-wrap:wrap; gap:0.5rem; align-items:center;">
                      <input
                        id="ma-emp-search"
                        type="search"
                        value="${esc(state.personalSearch)}"
                        placeholder="Buscar por nombre o identificación..."
                        style="flex:1 1 220px; height:2.25rem; padding:0 0.75rem; border:1px solid var(--border); border-radius:var(--radius); background:var(--card); font-size:0.8125rem;"
                      >
                      <select
                        id="ma-emp-area-filter"
                        aria-label="Filtrar por área"
                        style="height:2.25rem; padding:0 0.75rem; border:1px solid var(--border); border-radius:var(--radius); background:var(--card); font-size:0.8125rem;"
                      >
                        <option value="ALL" ${state.personalAreaFilter === 'ALL' ? 'selected' : ''}>Todas las áreas (${data.employees.length})</option>
                        ${PAYROLL_AREAS.map(([code, lbl]) => `<option value="${code}" ${state.personalAreaFilter === code ? 'selected' : ''}>${lbl}</option>`).join('')}
                      </select>
                    </div>

                    <div class="ma-table-wrap" style="max-height:420px; overflow-y:auto;">
                      <table class="ma-table">
                        <thead>
                          <tr>
                            <th style="width:42px;">#</th>
                            <th>Trabajador</th>
                            <th>Identificación</th>
                            <th>Área</th>
                            <th>Género</th>
                            <th>Vinculación</th>
                            <th>Grupo cargo</th>
                            <th>Procedencia</th>
                            <th>PILA</th>
                            <th class="num">Acciones</th>
                          </tr>
                        </thead>
                        <tbody id="ma-emp-tbody"></tbody>
                      </table>
                    </div>
                  `
              }
            </div>
          </div>
        </div>

        <!-- PASO 2: PROGRAMACIÓN DE TRABAJO Y CRUCE PILA + CONTRATISTAS -->
        <div class="ma-panel">
          <div class="ma-panel-head">
            <h2>2. Programación de trabajo, PILA y contratistas</h2>
            <span class="ma-badge ${pc.matched ? 'ok' : 'warn'}">${pc.matched ? 'Cuadrado con PILA' : 'Revisar cuadre PILA'}</span>
          </div>
          <form id="ma-form-personal-summary" class="ma-panel-body" style="display:flex; flex-direction:column; gap:1rem;">
            <div class="ma-form-grid-3">
              <div class="ma-field"><label for="ps-days">Días laborados en el mes</label><input id="ps-days" type="number" min="0" max="31" value="${sum.worked_days_month ?? 0}"></div>
              <div class="ma-field"><label for="ps-shift">Trabajadores por día / turno</label><input id="ps-shift" type="number" min="0" value="${sum.workers_per_day_shift ?? 0}"></div>
              <div class="ma-field"><label for="ps-susp">Días de suspensión</label><input id="ps-susp" type="number" min="0" max="31" value="${sum.suspended_days ?? 0}"></div>
            </div>

            <div class="ma-form-grid">
              <div class="ma-field">
                <label for="ps-cause">Causa oficial FBM de suspensión</label>
                <select id="ps-cause">
                  ${SUSPENSION_CAUSES.map(([val, lbl]) => `<option value="${val}" ${(sum.suspension_cause || 'NINGUNA') === val ? 'selected' : ''}>${lbl}</option>`).join('')}
                </select>
              </div>
              <div class="ma-field">
                <label for="ps-contractors">Contratistas activos en el mes</label>
                <input id="ps-contractors" type="number" min="0" value="${sum.active_contractors_count ?? 0}">
              </div>
            </div>

            <div class="ma-form-grid-3">
              <div class="ma-field"><label for="ps-gsalud">PILA Nómina · Salud</label><input id="ps-gsalud" type="number" min="0" value="${sum.pila_general_salud_count ?? 0}"></div>
              <div class="ma-field"><label for="ps-gpension">PILA Nómina · Pensión</label><input id="ps-gpension" type="number" min="0" value="${sum.pila_general_pension_count ?? 0}"></div>
              <div class="ma-field"><label for="ps-garl">PILA Nómina · ARL</label><input id="ps-garl" type="number" min="0" value="${sum.pila_general_arl_count ?? 0}"></div>
            </div>

            <div class="ma-form-grid-3">
              <div class="ma-field"><label for="ps-csalud">PILA Contratistas · Salud</label><input id="ps-csalud" type="number" min="0" value="${sum.pila_contractors_salud_count ?? 0}"></div>
              <div class="ma-field"><label for="ps-cpension">PILA Contratistas · Pensión</label><input id="ps-cpension" type="number" min="0" value="${sum.pila_contractors_pension_count ?? 0}"></div>
              <div class="ma-field"><label for="ps-carl">PILA Contratistas · ARL</label><input id="ps-carl" type="number" min="0" value="${sum.pila_contractors_arl_count ?? 0}"></div>
            </div>

            <details class="ma-details">
              <summary>
                <span>Accidentalidad minera mensual (Hoja F FBM) y soporte PILA</span>
                <span class="ma-hint">Accidentes: ${fmtInt(sum.accidents_count || 0)} · Días incap.: ${fmtNum(totalIncapDays, 1)}</span>
              </summary>
              <div class="ma-details-body" style="display:flex; flex-direction:column; gap:1rem;">
                <div class="ma-form-grid-3">
                  <div class="ma-field"><label for="ps-acc">Accidentes de trabajo</label><input id="ps-acc" type="number" min="0" value="${sum.accidents_count ?? 0}"></div>
                  <div class="ma-field"><label for="ps-near">Casi accidentes / incidentes</label><input id="ps-near" type="number" min="0" value="${sum.near_misses_count ?? 0}"></div>
                  <div class="ma-field"><label for="ps-fatal">Días perdidos por mortalidad</label><input id="ps-fatal" type="number" min="0" value="${sum.fatality_lost_days ?? 0}"></div>
                </div>
                <div class="ma-field">
                  <label for="ps-pila-file">Soporte planilla PILA (PDF / imagen opcional)</label>
                  <input id="ps-pila-file" type="file" accept=".pdf,.png,.jpg,.jpeg">
                  ${sum.pila_support_file_s3_key ? `<a href="${getApiBase(tenant.id)}/files?key=${encodeURIComponent(sum.pila_support_file_s3_key)}" target="_blank" class="ma-hint" style="color:var(--primary); font-weight:600;">Ver soporte PILA cargado</a>` : ''}
                </div>
              </div>
            </details>

            <div style="display:flex; justify-content:flex-end;">
              <button type="submit" class="ma-btn-primary">Guardar Mes</button>
            </div>
          </form>
        </div>

        <!-- PASO 3: AUSENCIAS E INCAPACIDADES POR TRABAJADOR -->
        <div class="ma-panel">
          <div class="ma-panel-head">
            <h2>3. Ausencias e incapacidades por trabajador</h2>
          </div>
          <div class="ma-panel-body" style="display:flex; flex-direction:column; gap:1rem;">
            ${
              data.employees.length === 0
                ? `<div class="ma-empty" style="padding:1.25rem;">Carga primero la nómina CSV del mes para asociar ausencias o incapacidades por trabajador.</div>`
                : `
                  <form id="ma-form-absence" class="ma-form-grid-3" style="align-items:end;">
                    <div class="ma-field">
                      <label for="abs-emp">Trabajador</label>
                      <select id="abs-emp" required>
                        <option value="">Seleccionar trabajador...</option>
                        ${data.employees.map((e) => `<option value="${esc(e.id)}">${esc(e.employee_full_name)} (${esc(e.document_id)})</option>`).join('')}
                      </select>
                    </div>
                    <div class="ma-field">
                      <label for="abs-type">Tipo de novedad</label>
                      <select id="abs-type">
                        ${ABSENCE_TYPES.map(([val, lbl]) => `<option value="${val}">${lbl}</option>`).join('')}
                      </select>
                    </div>
                    <div class="ma-field">
                      <label for="abs-days">Días de ausencia / incapacidad</label>
                      <input id="abs-days" type="number" step="0.5" min="0.5" placeholder="Ej. 3" required>
                    </div>
                    <div class="ma-field">
                      <label for="abs-start">Fecha inicio (opcional)</label>
                      <input id="abs-start" type="date">
                    </div>
                    <div class="ma-field">
                      <label for="abs-notes">Observación</label>
                      <input id="abs-notes" type="text" placeholder="Diagnóstico o motivo">
                    </div>
                    <div>
                      <button type="submit" class="ma-btn-primary" style="width:100%;">+ Registrar Novedad</button>
                    </div>
                  </form>
                `
            }

            <div class="ma-table-wrap">
              <table class="ma-table">
                <thead>
                  <tr>
                    <th>Trabajador</th>
                    <th>Identificación</th>
                    <th>Tipo de novedad</th>
                    <th class="num">Días</th>
                    <th>Observaciones</th>
                    <th class="num">Acción</th>
                  </tr>
                </thead>
                <tbody>
                  ${
                    data.absences.length === 0
                      ? `<tr><td colspan="6" style="text-align:center; color:var(--muted-foreground); padding:1.25rem;">Sin ausencias ni incapacidades registradas en ${MONTHS_FULL[state.month - 1]}.</td></tr>`
                      : data.absences.map((a) => `
                        <tr>
                          <td><strong>${esc(a.employee_full_name)}</strong></td>
                          <td class="nit">${esc(a.document_id)}</td>
                          <td>${esc(absLabels[a.absence_type] || a.absence_type)}</td>
                          <td class="num">${fmtNum(a.days_absent, 1)}</td>
                          <td>${esc(a.notes || '—')}</td>
                          <td class="num"><button type="button" class="ma-btn-danger-ghost" data-del-abs="${esc(a.id)}">Eliminar</button></td>
                        </tr>
                      `).join('')
                  }
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    `;

    header.bind(container);

    // Plantilla CSV oficial
    container.querySelector('#ma-btn-csv-template').addEventListener('click', () => {
      const csv = '\uFEFFTrabajador,Identificacion,Area,Genero,Tipo_Vinculacion,Grupo_Cargo,Procedencia\nCarlos Perez,1020304050,Explotacion,Hombre,Permanente,Operario_Obrero,Otros_Mun_Cundinamarca\nLaura Gomez,1030405060,Administracion,Mujer,Permanente,Directivo_Administrativo,Bogota_DC\n';
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `Plantilla_Nomina_Minero_Ambiental_${year}.csv`;
      a.click();
    });

    const handleCsvFile = async (file) => {
      if (!file) return;
      try {
        const csvText = await file.text();
        const res = await apiFetch(tenant.id, `/${year}/personal/${state.month}/payroll-import`, {
          method: 'POST',
          body: { file_name: file.name, csv_text: csvText }
        });
        notify(`Nómina importada: ${res.imported_count} trabajadores registrados en ${MONTHS_FULL[state.month - 1]}.`);
        renderMineroPersonal(container);
      } catch (err) {
        notify(err.message, 'error');
      }
    };

    const csvInput = container.querySelector('#ma-input-csv');
    csvInput.addEventListener('change', (e) => handleCsvFile(e.target.files[0]));

    const dropzone = container.querySelector('#ma-csv-dropzone');
    dropzone.addEventListener('click', () => csvInput.click());
    dropzone.addEventListener('dragover', (e) => { e.preventDefault(); dropzone.classList.add('is-dragover'); });
    dropzone.addEventListener('dragleave', () => dropzone.classList.remove('is-dragover'));
    dropzone.addEventListener('drop', (e) => {
      e.preventDefault();
      dropzone.classList.remove('is-dragover');
      handleCsvFile(e.dataTransfer.files[0]);
    });

    container.querySelector('#ma-btn-copy-prev').addEventListener('click', async () => {
      try {
        const res = await apiFetch(tenant.id, `/${year}/personal/${state.month}/copy-previous`, { method: 'POST', body: {} });
        notify(`Se copiaron ${res.copied_count} trabajadores del mes anterior.`);
        renderMineroPersonal(container);
      } catch (err) {
        notify(err.message, 'error');
      }
    });

    // Gestión interactiva del listado detallado de nómina (visualizar, editar, agregar, eliminar y exportar CSV)
    const contractLabels = Object.fromEntries(PAYROLL_CONTRACTS);
    const roleGroupLabels = Object.fromEntries(PAYROLL_ROLE_GROUPS);
    const originLabels = Object.fromEntries(PAYROLL_ORIGINS);
    const genderLabels = Object.fromEntries(PAYROLL_GENDERS);

    const openEmployeeDrawer = (emp = null) => {
      const isEdit = Boolean(emp && emp.id);
      openDrawer({
        id: 'ma-drawer-payroll-emp',
        title: isEdit ? `Editar trabajador · ${MONTHS_FULL[state.month - 1]} ${year}` : `Agregar trabajador · ${MONTHS_FULL[state.month - 1]} ${year}`,
        bodyHtml: `
          <form id="ma-form-payroll-emp" style="display:flex; flex-direction:column; gap:0.875rem;">
            <div class="ma-field">
              <label for="pe-name">Nombre completo del trabajador *</label>
              <input id="pe-name" type="text" value="${esc(emp?.employee_full_name || '')}" placeholder="Ej. Carlos Andrés Pérez" required>
            </div>
            <div class="ma-form-grid">
              <div class="ma-field">
                <label for="pe-doc">Identificación / Cédula *</label>
                <input id="pe-doc" type="text" value="${esc(emp?.document_id || '')}" placeholder="Ej. 1020304050" required>
              </div>
              <div class="ma-field">
                <label for="pe-gender">Género *</label>
                <select id="pe-gender" required>
                  ${PAYROLL_GENDERS.map(([code, lbl]) => `<option value="${code}" ${(emp?.gender || 'HOMBRE') === code ? 'selected' : ''}>${lbl}</option>`).join('')}
                </select>
              </div>
            </div>
            <div class="ma-form-grid">
              <div class="ma-field">
                <label for="pe-area">Área minera / operativa *</label>
                <select id="pe-area" required>
                  ${PAYROLL_AREAS.map(([code, lbl]) => `<option value="${code}" ${(emp?.mining_area || 'OPERACION') === code ? 'selected' : ''}>${lbl}</option>`).join('')}
                </select>
              </div>
              <div class="ma-field">
                <label for="pe-contract">Tipo de vinculación</label>
                <select id="pe-contract">
                  ${PAYROLL_CONTRACTS.map(([code, lbl]) => `<option value="${code}" ${(emp?.contract_category || 'PERMANENTE') === code ? 'selected' : ''}>${lbl}</option>`).join('')}
                </select>
              </div>
            </div>
            <div class="ma-form-grid">
              <div class="ma-field">
                <label for="pe-role">Grupo de cargo</label>
                <select id="pe-role">
                  ${PAYROLL_ROLE_GROUPS.map(([code, lbl]) => `<option value="${code}" ${(emp?.role_group || 'OPERARIO_OBRERO') === code ? 'selected' : ''}>${lbl}</option>`).join('')}
                </select>
              </div>
              <div class="ma-field">
                <label for="pe-origin">Procedencia</label>
                <select id="pe-origin">
                  ${PAYROLL_ORIGINS.map(([code, lbl]) => `<option value="${code}" ${(emp?.origin_region || '') === code ? 'selected' : ''}>${lbl}</option>`).join('')}
                </select>
              </div>
            </div>
            <label style="display:flex; align-items:center; gap:0.5rem; font-size:0.8125rem; color:var(--foreground); cursor:pointer;">
              <input id="pe-pila" type="checkbox" ${emp?.in_social_security_pila !== false ? 'checked' : ''}>
              <span>Incluido en cotización de seguridad social (PILA)</span>
            </label>
            <div id="pe-error" style="display:none; padding:0.625rem 0.75rem; border-radius:var(--radius); background:var(--danger-bg); color:var(--danger-fg); border:1px solid var(--danger-border); font-size:0.8125rem;"></div>
          </form>
        `,
        footerHtml: `
          <button type="button" class="ma-btn-secondary" data-close-drawer>Cancelar</button>
          <button type="button" id="ma-save-payroll-emp" class="ma-btn-primary">${isEdit ? 'Guardar cambios' : 'Agregar a nómina'}</button>
        `,
        onBind(backdrop, close) {
          const saveBtn = backdrop.querySelector('#ma-save-payroll-emp');
          const errBox = backdrop.querySelector('#pe-error');
          const submitEmployee = async () => {
            errBox.style.display = 'none';
            const body = {
              employee_full_name: backdrop.querySelector('#pe-name').value.trim(),
              document_id: backdrop.querySelector('#pe-doc').value.trim(),
              mining_area: backdrop.querySelector('#pe-area').value,
              gender: backdrop.querySelector('#pe-gender').value,
              contract_category: backdrop.querySelector('#pe-contract').value,
              role_group: backdrop.querySelector('#pe-role').value,
              origin_region: backdrop.querySelector('#pe-origin').value,
              in_social_security_pila: backdrop.querySelector('#pe-pila').checked
            };
            if (!body.employee_full_name || !body.document_id) {
              errBox.textContent = 'El nombre completo y la identificación son obligatorios.';
              errBox.style.display = 'block';
              return;
            }
            saveBtn.disabled = true;
            try {
              const endpoint = isEdit
                ? `/${year}/personal/${state.month}/employees/${encodeURIComponent(emp.id)}`
                : `/${year}/personal/${state.month}/employees`;
              await apiFetch(tenant.id, endpoint, { method: isEdit ? 'PUT' : 'POST', body });
              close();
              notify(isEdit ? 'Datos del trabajador actualizados.' : 'Trabajador agregado a la nómina del mes.');
              renderMineroPersonal(container);
            } catch (err) {
              errBox.textContent = err.message;
              errBox.style.display = 'block';
              saveBtn.disabled = false;
            }
          };
          saveBtn.addEventListener('click', submitEmployee);
          backdrop.querySelector('#ma-form-payroll-emp').addEventListener('submit', (ev) => {
            ev.preventDefault();
            submitEmployee();
          });
        }
      });
    };

    const renderEmployeesTable = () => {
      const tbody = container.querySelector('#ma-emp-tbody');
      const countLbl = container.querySelector('#ma-emp-count-label');
      if (!tbody) return;
      const q = (state.personalSearch || '').trim().toLowerCase();
      const areaF = state.personalAreaFilter || 'ALL';
      const filtered = (data.employees || []).filter((e) => {
        if (areaF !== 'ALL' && e.mining_area !== areaF) return false;
        if (q) {
          const hay = `${e.employee_full_name || ''} ${e.document_id || ''}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
      if (countLbl) {
        countLbl.textContent = filtered.length === data.employees.length
          ? fmtInt(data.employees.length)
          : `${fmtInt(filtered.length)} de ${fmtInt(data.employees.length)}`;
      }
      if (filtered.length === 0) {
        tbody.innerHTML = `<tr><td colspan="10" style="text-align:center; color:var(--muted-foreground); padding:1.25rem;">No se encontraron trabajadores con el filtro aplicado.</td></tr>`;
        return;
      }
      tbody.innerHTML = filtered.map((e, idx) => `
        <tr>
          <td class="tabular-nums" style="color:var(--muted-foreground);">${idx + 1}</td>
          <td><strong>${esc(e.employee_full_name)}</strong></td>
          <td class="nit">${esc(e.document_id)}</td>
          <td><span class="ma-badge neutral">${esc(areaLabels[e.mining_area] || e.mining_area)}</span></td>
          <td>${esc(genderLabels[e.gender] || e.gender)}</td>
          <td>${esc(contractLabels[e.contract_category] || e.contract_category || 'Permanente')}</td>
          <td>${esc(roleGroupLabels[e.role_group] || e.role_group || 'Operario / Obrero')}</td>
          <td>${esc(originLabels[e.origin_region || ''] || e.origin_region || '—')}</td>
          <td><span class="ma-badge ${e.in_social_security_pila !== false ? 'ok' : 'warn'}">${e.in_social_security_pila !== false ? 'Sí' : 'No'}</span></td>
          <td class="num" style="white-space:nowrap;">
            <button type="button" class="ma-btn-secondary" style="padding:0.25rem 0.6rem; font-size:0.75rem;" data-edit-emp="${esc(e.id)}">Editar</button>
            <button type="button" class="ma-btn-danger-ghost" style="padding:0.25rem 0.5rem; font-size:0.75rem;" data-del-emp="${esc(e.id)}">Eliminar</button>
          </td>
        </tr>
      `).join('');

      tbody.querySelectorAll('[data-edit-emp]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const emp = data.employees.find((x) => x.id === btn.getAttribute('data-edit-emp'));
          if (emp) openEmployeeDrawer(emp);
        });
      });

      tbody.querySelectorAll('[data-del-emp]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const emp = data.employees.find((x) => x.id === btn.getAttribute('data-del-emp'));
          if (!emp) return;
          if (!confirm(`¿Eliminar a "${emp.employee_full_name}" (ID ${emp.document_id}) de la nómina de ${MONTHS_FULL[state.month - 1]} ${year}?`)) return;
          try {
            await apiFetch(tenant.id, `/${year}/personal/${state.month}/employees/${encodeURIComponent(emp.id)}`, { method: 'DELETE' });
            notify(`Trabajador ${emp.employee_full_name} eliminado de la nómina.`);
            renderMineroPersonal(container);
          } catch (err) {
            notify(err.message, 'error');
          }
        });
      });
    };

    renderEmployeesTable();

    container.querySelector('#ma-emp-search')?.addEventListener('input', (e) => {
      state.personalSearch = e.target.value;
      renderEmployeesTable();
    });
    container.querySelector('#ma-emp-area-filter')?.addEventListener('change', (e) => {
      state.personalAreaFilter = e.target.value;
      renderEmployeesTable();
    });
    container.querySelector('#ma-btn-add-emp')?.addEventListener('click', () => openEmployeeDrawer(null));

    container.querySelector('#ma-btn-export-emp-csv')?.addEventListener('click', () => {
      const csvEsc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
      const headerRow = 'Trabajador,Identificacion,Area,Genero,Tipo_Vinculacion,Grupo_Cargo,Procedencia';
      const rows = (data.employees || []).map((e) => [
        e.employee_full_name,
        e.document_id,
        areaLabels[e.mining_area] || e.mining_area,
        genderLabels[e.gender] || e.gender,
        e.contract_category || 'PERMANENTE',
        e.role_group || 'OPERARIO_OBRERO',
        e.origin_region || ''
      ].map(csvEsc).join(','));
      const csv = '\uFEFF' + [headerRow, ...rows].join('\n') + '\n';
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const a = document.createElement('a');
      const objUrl = URL.createObjectURL(blob);
      a.href = objUrl;
      a.download = `Nomina_${MONTHS[state.month - 1]}_${year}.csv`;
      a.click();
      URL.revokeObjectURL(objUrl);
    });

    container.querySelector('#ma-btn-clear-payroll')?.addEventListener('click', async () => {
      if (!confirm(`¿Vaciar toda la nómina cargada de ${MONTHS_FULL[state.month - 1]} ${year} (${data.employees.length} trabajadores)? Esta acción también eliminará las ausencias asociadas a este mes.`)) return;
      try {
        const res = await apiFetch(tenant.id, `/${year}/personal/${state.month}/employees`, { method: 'DELETE' });
        state.personalSearch = '';
        state.personalAreaFilter = 'ALL';
        notify(`Nómina de ${MONTHS_FULL[state.month - 1]} vaciada (${res.removed_count} registros eliminados).`);
        renderMineroPersonal(container);
      } catch (err) {
        notify(err.message, 'error');
      }
    });

    container.querySelector('#ma-form-personal-summary').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const pilaFile = container.querySelector('#ps-pila-file')?.files?.[0];
        let pilaB64 = null;
        if (pilaFile) pilaB64 = await readFileAsBase64(pilaFile);
        await apiFetch(tenant.id, `/${year}/personal/${state.month}/summary`, {
          method: 'PUT',
          body: {
            worked_days_month: parseInt(container.querySelector('#ps-days').value, 10) || 0,
            workers_per_day_shift: parseInt(container.querySelector('#ps-shift').value, 10) || 0,
            suspended_days: parseInt(container.querySelector('#ps-susp').value, 10) || 0,
            suspension_cause: container.querySelector('#ps-cause').value,
            active_contractors_count: parseInt(container.querySelector('#ps-contractors').value, 10) || 0,
            pila_general_salud_count: parseInt(container.querySelector('#ps-gsalud').value, 10) || 0,
            pila_general_pension_count: parseInt(container.querySelector('#ps-gpension').value, 10) || 0,
            pila_general_arl_count: parseInt(container.querySelector('#ps-garl').value, 10) || 0,
            pila_contractors_salud_count: parseInt(container.querySelector('#ps-csalud').value, 10) || 0,
            pila_contractors_pension_count: parseInt(container.querySelector('#ps-cpension').value, 10) || 0,
            pila_contractors_arl_count: parseInt(container.querySelector('#ps-carl').value, 10) || 0,
            accidents_count: parseInt(container.querySelector('#ps-acc').value, 10) || 0,
            near_misses_count: parseInt(container.querySelector('#ps-near').value, 10) || 0,
            fatality_lost_days: parseInt(container.querySelector('#ps-fatal').value, 10) || 0,
            pila_file_base64: pilaB64,
            pila_file_name: pilaFile?.name || null
          }
        });
        notify(`Programación y cruce PILA de ${MONTHS_FULL[state.month - 1]} guardados.`);
        renderMineroPersonal(container);
      } catch (err) {
        notify(err.message, 'error');
      }
    });

    container.querySelector('#ma-form-absence')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await apiFetch(tenant.id, `/${year}/personal/${state.month}/absences`, {
          method: 'POST',
          body: {
            payroll_employee_id: container.querySelector('#abs-emp').value,
            absence_type: container.querySelector('#abs-type').value,
            days_absent: parseFloat(container.querySelector('#abs-days').value) || 0,
            start_date: container.querySelector('#abs-start').value,
            notes: container.querySelector('#abs-notes').value
          }
        });
        notify('Novedad laboral registrada.');
        renderMineroPersonal(container);
      } catch (err) {
        notify(err.message, 'error');
      }
    });

    container.querySelectorAll('[data-del-abs]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (!confirm('¿Eliminar este registro de ausencia/incapacidad?')) return;
        try {
          await apiFetch(tenant.id, `/${year}/personal/${state.month}/absences/${btn.getAttribute('data-del-abs')}`, { method: 'DELETE' });
          notify('Registro eliminado.');
          renderMineroPersonal(container);
        } catch (err) {
          notify(err.message, 'error');
        }
      });
    });
  } catch (err) {
    container.innerHTML = `<div class="ma-panel"><div class="ma-empty">${esc(err.message)}</div></div>`;
  }
}

// =============================================================================
// MENÚ 3: CONTABLE (RECURSOS/COMBUSTIBLE Y SST CON FACTURA OBLIGATORIA)
// =============================================================================
export async function renderMineroContable(container) {
  const tenant = resolveTenantForModule(container, renderMineroContable);
  if (!tenant) return;
  let year = getActiveYear();
  const block = state.contableTab;
  const categories = block === 'SST' ? SST_CATEGORIES : RECURSOS_CATEGORIES;
  const catLabelMap = Object.fromEntries([...RECURSOS_CATEGORIES, ...SST_CATEGORIES].map((c) => [c.code, c.label]));

  const renderSeq = beginMineroAsyncRender(container, 'contable', 'Cargando módulo Contable...');

  try {
    let [overview, data] = await Promise.all([
      apiFetch(tenant.id, `/${year}/overview`),
      apiFetch(tenant.id, `/${year}/contable?month=${state.month}&block=${block}`)
    ]);
    if (container._maRenderSeq !== renderSeq) return;

    const fallback = await resolveMineroYearIfEmpty(tenant.id, year, overview);
    if (container._maRenderSeq !== renderSeq) return;
    if (fallback) {
      year = fallback.year;
      overview = fallback.overview;
      data = await apiFetch(tenant.id, `/${year}/contable?month=${state.month}&block=${block}`);
      if (container._maRenderSeq !== renderSeq) return;
    }

    const header = renderWorkspaceHeader({
      sectionKey: 'contable',
      title: 'Contable',
      subtitle: 'Control mensual de facturas de recursos, combustibles, construcción (Hoja B.3) e inversión SST',
      tenant,
      overview,
      onChangePeriod: () => renderMineroContable(container)
    });

    container.innerHTML = `
      <div class="ma-root" data-ma-section="contable">
        ${header.html}

        <div class="ma-kpi-grid">
          <div class="ma-kpi">
            <div class="ma-kpi-label">Total del bloque en ${MONTHS[state.month - 1]}</div>
            <div class="ma-kpi-value">${fmtCOP(data.totals.filtered_total)}</div>
            <div class="ma-kpi-sub">${data.invoices.length} factura(s) con soporte</div>
          </div>
          <div class="ma-kpi">
            <div class="ma-kpi-label">Acumulado anual · Recursos y Combustible</div>
            <div class="ma-kpi-value">${fmtCOP(data.totals.annual_recursos_total)}</div>
            <div class="ma-kpi-sub">Vigencia ${year}</div>
          </div>
          <div class="ma-kpi">
            <div class="ma-kpi-label">Acumulado anual · Inversión SST</div>
            <div class="ma-kpi-value">${fmtCOP(data.totals.annual_sst_total)}</div>
            <div class="ma-kpi-sub">Vigencia ${year}</div>
          </div>
          <div class="ma-kpi">
            <div class="ma-kpi-label">Total contable minero ${year}</div>
            <div class="ma-kpi-value">${fmtCOP((data.totals.annual_recursos_total || 0) + (data.totals.annual_sst_total || 0))}</div>
            <div class="ma-kpi-sub">100% respaldado con anexo obligatorio</div>
          </div>
        </div>

        <div class="ma-panel">
          <div class="ma-panel-head">
            <div class="ma-tabs" role="tablist">
              <button type="button" class="ma-tab ${block === 'RECURSOS_COMBUSTIBLE' ? 'is-active' : ''}" data-contable-tab="RECURSOS_COMBUSTIBLE">1. Recursos y Combustible</button>
              <button type="button" class="ma-tab ${block === 'SST' ? 'is-active' : ''}" data-contable-tab="SST">2. SST</button>
            </div>
            <div style="display:flex; flex-wrap:wrap; gap:0.5rem;">
              ${block === 'SST' ? `<button type="button" id="ma-btn-zip-sst" class="ma-btn-secondary">Descargar Facturas SST (.ZIP)</button>` : ''}
              <button type="button" id="ma-btn-new-invoice" class="ma-btn-primary">+ Registrar Factura</button>
            </div>
          </div>

          <div class="ma-table-wrap">
            <table class="ma-table">
              <thead>
                <tr>
                  <th>Fecha</th>
                  <th>Categoría</th>
                  <th>Concepto / Detalle</th>
                  <th class="num">Cantidad</th>
                  <th>Unidad</th>
                  <th class="num">Valor Unitario</th>
                  <th class="num">Valor Pagado</th>
                  <th>Soporte</th>
                  <th class="num">Acción</th>
                </tr>
              </thead>
              <tbody>
                ${
                  data.invoices.length === 0
                    ? `<tr><td colspan="9" style="text-align:center; padding:2rem; color:var(--muted-foreground);">No hay facturas registradas en ${MONTHS_FULL[state.month - 1]} ${year} para este bloque.</td></tr>`
                    : data.invoices.map((inv) => `
                      <tr>
                        <td class="nit">${esc(inv.reception_or_purchase_date)}</td>
                        <td><span class="ma-badge neutral">${esc(catLabelMap[inv.concept_category] || inv.concept_category)}</span></td>
                        <td>
                          <strong>${esc(inv.item_detail_concept || '—')}</strong>
                          ${inv.supplier_name ? `<div class="ma-hint">${esc(inv.supplier_name)}${inv.invoice_number ? ` · Fact. ${esc(inv.invoice_number)}` : ''}</div>` : ''}
                          ${inv.intervention_location ? `<div class="ma-hint">Lugar: ${esc(inv.intervention_location)}${inv.intervention_area_m2 ? ` (${fmtNum(inv.intervention_area_m2)} m²)` : ''}</div>` : ''}
                        </td>
                        <td class="num">${fmtNum(inv.quantity)}</td>
                        <td>${esc(inv.unit_of_measure)}</td>
                        <td class="num">${fmtCOP(inv.unit_value)}</td>
                        <td class="num"><strong>${fmtCOP(inv.total_value)}</strong></td>
                        <td>
                          <a href="${getApiBase(tenant.id)}/files?key=${encodeURIComponent(inv.invoice_file_s3_key)}" target="_blank" rel="noopener" style="color:var(--primary); font-weight:600; text-decoration:none;">Ver soporte</a>
                        </td>
                        <td class="num"><button type="button" class="ma-btn-danger-ghost" data-del-inv="${esc(inv.id)}">Eliminar</button></td>
                      </tr>
                    `).join('')
                }
                ${
                  data.invoices.length > 0
                    ? `<tr class="is-total"><td colspan="6">TOTAL ${MONTHS_FULL[state.month - 1].toUpperCase()} (${block === 'SST' ? 'SST' : 'RECURSOS Y COMBUSTIBLE'})</td><td class="num">${fmtCOP(data.totals.filtered_total)}</td><td colspan="2"></td></tr>`
                    : ''
                }
              </tbody>
            </table>
          </div>
        </div>
      </div>
    `;

    header.bind(container);

    container.querySelectorAll('[data-contable-tab]').forEach((t) => {
      t.addEventListener('click', () => {
        state.contableTab = t.getAttribute('data-contable-tab');
        renderMineroContable(container);
      });
    });

    container.querySelector('#ma-btn-zip-sst')?.addEventListener('click', () => {
      downloadWithAuth(`${getApiBase(tenant.id)}/${year}/contable/sst/download-zip?month=${state.month}`, `Facturas_SST_${year}_M${String(state.month).padStart(2, '0')}.zip`);
    });

    container.querySelectorAll('[data-del-inv]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (!confirm('¿Eliminar esta factura del registro mensual?')) return;
        try {
          await apiFetch(tenant.id, `/${year}/contable/invoices/${btn.getAttribute('data-del-inv')}`, { method: 'DELETE' });
          notify('Factura eliminada.');
          renderMineroContable(container);
        } catch (err) {
          notify(err.message, 'error');
        }
      });
    });

    container.querySelector('#ma-btn-new-invoice').addEventListener('click', () => {
      const defaultDate = `${year}-${String(state.month).padStart(2, '0')}-01`;
      openDrawer({
        id: 'ma-drawer-invoice',
        title: `Registrar Factura · ${block === 'SST' ? 'SST' : 'Recursos y Combustible'}`,
        bodyHtml: `
          <form id="ma-form-invoice" style="display:flex; flex-direction:column; gap:0.875rem;">
            <div class="ma-form-grid">
              <div class="ma-field">
                <label for="inv-date">Fecha de recepción / compra *</label>
                <input id="inv-date" type="date" value="${defaultDate}" required>
              </div>
              <div class="ma-field">
                <label for="inv-cat">Categoría *</label>
                <select id="inv-cat" required>
                  ${categories.map((c) => `<option value="${c.code}" data-unit="${c.unit}">${c.label}</option>`).join('')}
                </select>
              </div>
            </div>

            <div class="ma-field">
              <label for="inv-concept">Concepto / detalle del ítem *</label>
              <input id="inv-concept" type="text" placeholder="Ej. Suministro carbón térmico o compra cascos EPP" required>
            </div>

            <div class="ma-form-grid">
              <div class="ma-field"><label for="inv-supplier">Proveedor (opcional)</label><input id="inv-supplier" type="text" placeholder="Nombre del proveedor"></div>
              <div class="ma-field"><label for="inv-number">N° de factura (opcional)</label><input id="inv-number" type="text" placeholder="Ej. FE-1042"></div>
            </div>

            <div id="inv-construction-extra" class="ma-form-grid hidden">
              <div class="ma-field"><label for="inv-loc">Área de intervención (lugar)</label><input id="inv-loc" type="text" placeholder="Ej. Patio de secado / Vía acceso"></div>
              <div class="ma-field"><label for="inv-m2">Área de intervención (m²)</label><input id="inv-m2" type="number" step="0.01" min="0" placeholder="0.00"></div>
            </div>

            <div class="ma-form-grid-3">
              <div class="ma-field"><label for="inv-unit">Unidad *</label><input id="inv-unit" type="text" value="${categories[0].unit}" required></div>
              <div class="ma-field"><label for="inv-qty">Cantidad *</label><input id="inv-qty" type="number" step="0.01" min="0" value="1" required></div>
              <div class="ma-field"><label for="inv-uval">Valor unitario ($)</label><input id="inv-uval" type="number" step="0.01" min="0" value="0"></div>
            </div>

            <div class="ma-field">
              <label for="inv-total">Valor total / pagado ($ COP) *</label>
              <input id="inv-total" type="number" step="0.01" min="0" value="0" required>
            </div>

            <div class="ma-field">
              <label for="inv-file">Anexo obligatorio de factura (PDF, JPG o PNG) *</label>
              <input id="inv-file" type="file" accept=".pdf,.jpg,.jpeg,.png" required>
              <span class="ma-hint">Requerido para auditoría FBM y soporte contable.</span>
            </div>
            <div id="inv-error" style="display:none; padding:0.625rem 0.75rem; border-radius:var(--radius); background:var(--danger-bg); color:var(--danger-fg); border:1px solid var(--danger-border); font-size:0.8125rem;"></div>
          </form>
        `,
        footerHtml: `
          <button type="button" class="ma-btn-secondary" data-close-drawer>Cancelar</button>
          <button type="button" id="ma-save-invoice" class="ma-btn-primary">Guardar Factura</button>
        `,
        onBind(backdrop, close) {
          const catSel = backdrop.querySelector('#inv-cat');
          const unitIn = backdrop.querySelector('#inv-unit');
          const extraBox = backdrop.querySelector('#inv-construction-extra');
          const qtyIn = backdrop.querySelector('#inv-qty');
          const uvalIn = backdrop.querySelector('#inv-uval');
          const totIn = backdrop.querySelector('#inv-total');

          const syncCat = () => {
            const opt = catSel.options[catSel.selectedIndex];
            if (opt?.dataset?.unit) unitIn.value = opt.dataset.unit;
            extraBox.classList.toggle('hidden', catSel.value !== 'CONSTRUCCION_MANTENIMIENTO');
          };
          catSel.addEventListener('change', syncCat);
          syncCat();

          const recalc = () => {
            const q = parseFloat(qtyIn.value) || 0;
            const u = parseFloat(uvalIn.value) || 0;
            if (u > 0) totIn.value = (q * u).toFixed(2);
          };
          qtyIn.addEventListener('input', recalc);
          uvalIn.addEventListener('input', recalc);

          backdrop.querySelector('#ma-save-invoice').addEventListener('click', async () => {
            const errEl = backdrop.querySelector('#inv-error');
            errEl.style.display = 'none';
            const file = backdrop.querySelector('#inv-file').files[0];
            if (!file) {
              errEl.textContent = 'Debes adjuntar el archivo de factura (PDF o imagen) antes de guardar.';
              errEl.style.display = 'block';
              return;
            }
            const concept = backdrop.querySelector('#inv-concept').value.trim();
            if (!concept) {
              errEl.textContent = 'Ingresa el concepto o detalle de la factura.';
              errEl.style.display = 'block';
              return;
            }
            try {
              const fileB64 = await readFileAsBase64(file);
              await apiFetch(tenant.id, `/${year}/contable/invoices`, {
                method: 'POST',
                body: {
                  accounting_block: block,
                  period_month: state.month,
                  reception_or_purchase_date: backdrop.querySelector('#inv-date').value,
                  concept_category: catSel.value,
                  item_detail_concept: concept,
                  supplier_name: backdrop.querySelector('#inv-supplier').value,
                  invoice_number: backdrop.querySelector('#inv-number').value,
                  unit_of_measure: unitIn.value,
                  quantity: parseFloat(qtyIn.value) || 0,
                  unit_value: parseFloat(uvalIn.value) || 0,
                  total_value: parseFloat(totIn.value) || 0,
                  intervention_location: backdrop.querySelector('#inv-loc').value,
                  intervention_area_m2: backdrop.querySelector('#inv-m2').value,
                  file_base64: fileB64,
                  file_name: file.name,
                  file_mime_type: file.type || 'application/pdf'
                }
              });
              close();
              notify('Factura y soporte guardados en servidor.');
              renderMineroContable(container);
            } catch (err) {
              errEl.textContent = err.message;
              errEl.style.display = 'block';
            }
          });
        }
      });
    });
  } catch (err) {
    container.innerHTML = `<div class="ma-panel"><div class="ma-empty">${esc(err.message)}</div></div>`;
  }
}

// =============================================================================
// MENÚ 4: RESPEL (RESIDUOS PELIGROSOS MES A MES + CATÁLOGO EXTENSIBLE + MATRIZ)
// =============================================================================
export async function renderMineroRespel(container) {
  const tenant = resolveTenantForModule(container, renderMineroRespel);
  if (!tenant) return;
  let year = getActiveYear();

  const renderSeq = beginMineroAsyncRender(container, 'respel', 'Cargando módulo RESPEL...');

  try {
    let [overview, data] = await Promise.all([
      apiFetch(tenant.id, `/${year}/overview`),
      apiFetch(tenant.id, `/${year}/respel?month=${state.month}`)
    ]);
    if (container._maRenderSeq !== renderSeq) return;

    const fallback = await resolveMineroYearIfEmpty(tenant.id, year, overview);
    if (container._maRenderSeq !== renderSeq) return;
    if (fallback) {
      year = fallback.year;
      overview = fallback.overview;
      data = await apiFetch(tenant.id, `/${year}/respel?month=${state.month}`);
      if (container._maRenderSeq !== renderSeq) return;
    }

    const header = renderWorkspaceHeader({
      sectionKey: 'respel',
      title: 'RESPEL · Residuos Peligrosos',
      subtitle: 'Registro mensual de almacenamiento temporal, catálogo extensible y consolidado anual IDEAM (Decreto 1076 de 2015)',
      tenant,
      overview,
      onChangePeriod: () => renderMineroRespel(container)
    });

    const k = data.kpis;
    const ideam = k.ideam_category || { label: 'Micro generador (< 10 kg/mes)', tone: 'ok' };
    const filteredRecords = state.respelFilterCat === 'ALL'
      ? data.records
      : data.records.filter((r) => r.waste_catalog_id === state.respelFilterCat);

    // Agrupación del mes por tipo de residuo
    const monthGrouped = new Map();
    filteredRecords.forEach((r) => {
      const cur = monthGrouped.get(r.waste_catalog_id) || { name: r.waste_name, unit: r.quantity_unit, qty: 0, vol: 0, kg: 0, count: 0 };
      cur.qty += Number(r.quantity_generated || 0);
      cur.vol += Number(r.volume_m3 || 0);
      cur.kg += Number(r.weight_kg || 0);
      cur.count += 1;
      monthGrouped.set(r.waste_catalog_id, cur);
    });

    const empSlug = String(tenant.razonSocial || tenant.id).replace(/[^a-zA-Z0-9_-]+/g, '_');

    const monthViewHtml = `
      <div class="ma-panel-head" style="border-top:1px solid var(--border); background:var(--background);">
        <div style="display:flex; align-items:center; gap:0.5rem; flex-wrap:wrap;">
          <label for="respel-filter-cat" style="font-size:0.75rem; font-weight:600; color:var(--muted-foreground);">Filtrar por residuo:</label>
          <select id="respel-filter-cat" style="height:2rem; padding:0 0.625rem; border:1px solid var(--border); border-radius:0.375rem; background:var(--card); font-size:0.8125rem;">
            <option value="ALL">Todos los residuos (${data.records.length})</option>
            ${data.catalog.map((c) => `<option value="${esc(c.id)}" ${state.respelFilterCat === c.id ? 'selected' : ''}>${esc(c.waste_name)}</option>`).join('')}
          </select>
        </div>
        <span class="ma-badge ${ideam.tone}">${esc(ideam.label)} · Prom. ${fmtNum(k.avg_monthly_kg)} kg/mes</span>
      </div>

      <div class="ma-table-wrap">
        <table class="ma-table">
          <thead>
            <tr>
              <th>Fecha Almacenamiento</th>
              <th>Tipo de Residuo</th>
              <th class="num">Cantidad Generada</th>
              <th class="num">Volumen (m³)</th>
              <th class="num">Peso (kg)</th>
              <th>Estado / Soporte</th>
              <th class="num">Acciones</th>
            </tr>
          </thead>
          <tbody>
            ${
              filteredRecords.length === 0
                ? `<tr><td colspan="7" style="text-align:center; padding:2rem; color:var(--muted-foreground);">Sin residuos peligrosos registrados en ${MONTHS_FULL[state.month - 1]} ${year}. Usa <strong>+ Registrar Residuo Peligroso</strong>.</td></tr>`
                : filteredRecords.map((r) => `
                  <tr>
                    <td class="nit">${esc(r.storage_date)}</td>
                    <td>
                      <strong>${esc(r.waste_name)}</strong>
                      ${r.respel_code ? `<div class="ma-hint">${esc(r.respel_code)}</div>` : ''}
                    </td>
                    <td class="num">${fmtNum(r.quantity_generated, 2)} ${esc(r.quantity_unit || '')}</td>
                    <td class="num">${fmtNum(r.volume_m3, 3)}</td>
                    <td class="num"><strong>${fmtNum(r.weight_kg, 2)}</strong></td>
                    <td>
                      <span class="ma-badge ${r.disposal_status === 'ENTREGADO_GESTOR_AUTORIZADO' ? 'ok' : 'warn'}">
                        ${r.disposal_status === 'ENTREGADO_GESTOR_AUTORIZADO' ? 'Entregado a gestor' : 'Almacenado'}
                      </span>
                      ${r.certificate_s3_key ? `<div><a href="${getApiBase(tenant.id)}/files?key=${encodeURIComponent(r.certificate_s3_key)}" target="_blank" style="font-size:0.75rem; color:var(--primary); font-weight:600;">Ver certificado</a></div>` : ''}
                    </td>
                    <td class="num" style="white-space:nowrap;">
                      <button type="button" class="ma-btn-secondary" style="min-height:1.875rem; padding:0 0.5rem; font-size:0.75rem; border-color:var(--primary); color:var(--primary);" data-label-respel="${esc(r.id)}" title="Generar ficha y etiqueta SGA para pegar en bolsa">Etiqueta SGA</button>
                      <button type="button" class="ma-btn-secondary" style="min-height:1.875rem; padding:0 0.5rem; font-size:0.75rem;" data-edit-respel="${esc(r.id)}">Editar</button>
                      <button type="button" class="ma-btn-danger-ghost" data-del-respel="${esc(r.id)}">Eliminar</button>
                    </td>
                  </tr>
                `).join('')
            }
            ${
              filteredRecords.length > 0
                ? `<tr class="is-total">
                    <td colspan="2">TOTAL ${MONTHS_FULL[state.month - 1].toUpperCase()}</td>
                    <td class="num">${fmtNum(filteredRecords.reduce((s, r) => s + Number(r.quantity_generated || 0), 0), 2)}</td>
                    <td class="num">${fmtNum(filteredRecords.reduce((s, r) => s + Number(r.volume_m3 || 0), 0), 3)} m³</td>
                    <td class="num">${fmtNum(filteredRecords.reduce((s, r) => s + Number(r.weight_kg || 0), 0), 2)} kg</td>
                    <td colspan="2"></td>
                  </tr>`
                : ''
            }
          </tbody>
        </table>
      </div>

      ${
        monthGrouped.size > 0
          ? `<div class="ma-panel-body" style="border-top:1px solid var(--border); background:var(--background);">
              <div style="font-size:0.75rem; font-weight:600; color:var(--muted-foreground); margin-bottom:0.5rem;">Resumen del mes por tipo de residuo</div>
              <div style="display:flex; flex-wrap:wrap; gap:0.5rem;">
                ${Array.from(monthGrouped.values()).map((g) => `
                  <div style="padding:0.5rem 0.75rem; background:var(--card); border:1px solid var(--border); border-radius:var(--radius); font-size:0.8125rem; font-variant-numeric:tabular-nums;">
                    <strong>${esc(g.name)}</strong>: ${fmtNum(g.kg, 2)} kg · ${fmtNum(g.vol, 3)} m³ · ${fmtNum(g.qty, 2)} ${esc(g.unit || '')}
                  </div>
                `).join('')}
              </div>
            </div>`
          : ''
      }
    `;

    const metricKey = state.respelMetric;
    const metricDec = metricKey === 'volume_m3' ? 3 : 2;
    const metricLabel = metricKey === 'volume_m3' ? 'Volumen (m³)' : (metricKey === 'quantity_generated' ? 'Cantidad Generada' : 'Peso (kg)');

    const annualViewHtml = `
      <div class="ma-panel-head" style="border-top:1px solid var(--border); background:var(--background);">
        <div class="ma-tabs" role="tablist" aria-label="Métrica de la matriz RESPEL">
          <button type="button" class="ma-tab ${metricKey === 'weight_kg' ? 'is-active' : ''}" data-respel-metric="weight_kg">Peso (kg)</button>
          <button type="button" class="ma-tab ${metricKey === 'volume_m3' ? 'is-active' : ''}" data-respel-metric="volume_m3">Volumen (m³)</button>
          <button type="button" class="ma-tab ${metricKey === 'quantity_generated' ? 'is-active' : ''}" data-respel-metric="quantity_generated">Cantidad Generada</button>
        </div>
        <span class="ma-badge ${ideam.tone}">Categoría IDEAM (Dec. 1076): ${esc(ideam.label)}</span>
      </div>
      <div class="ma-table-wrap">
        <table class="ma-table">
          <thead>
            <tr>
              <th>Residuo Peligroso</th>
              ${MONTHS.map((m) => `<th class="num">${m}</th>`).join('')}
              <th class="num">Total Anual</th>
              <th class="num">Prom. (kg/mes)</th>
            </tr>
          </thead>
          <tbody>
            ${data.matrix.map((row) => {
              const totVal = metricKey === 'volume_m3' ? row.total_volume_m3 : (metricKey === 'quantity_generated' ? row.total_quantity : row.total_weight_kg);
              return `
                <tr>
                  <td><strong>${esc(row.waste_name)}</strong></td>
                  ${row.months.map((m) => `<td class="num">${Number(m[metricKey] || 0) > 0 ? fmtNum(m[metricKey], metricDec) : '—'}</td>`).join('')}
                  <td class="num"><strong>${fmtNum(totVal, metricDec)}</strong></td>
                  <td class="num">${fmtNum(row.avg_monthly_kg, 2)}</td>
                </tr>
              `;
            }).join('')}
            <tr class="is-total">
              <td>TOTAL ${metricLabel.toUpperCase()}</td>
              ${MONTHS.map((_, i) => {
                const colSum = data.matrix.reduce((s, row) => s + Number(row.months[i][metricKey] || 0), 0);
                return `<td class="num">${fmtNum(colSum, metricDec)}</td>`;
              }).join('')}
              <td class="num">${fmtNum(metricKey === 'volume_m3' ? k.annual_volume_m3 : (metricKey === 'quantity_generated' ? k.annual_quantity : k.annual_weight_kg), metricDec)}</td>
              <td class="num">${fmtNum(k.avg_monthly_kg, 2)}</td>
            </tr>
          </tbody>
        </table>
      </div>
    `;

    container.innerHTML = `
      <div class="ma-root" data-ma-section="respel">
        ${header.html}

        <div class="ma-kpi-grid">
          <div class="ma-kpi">
            <div class="ma-kpi-label">Peso total generado (${MONTHS[state.month - 1]})</div>
            <div class="ma-kpi-value">${fmtNum(k.month_weight_kg, 2)} kg</div>
            <div class="ma-kpi-sub">Acumulado ${year}: ${fmtNum(k.annual_weight_kg, 2)} kg</div>
          </div>
          <div class="ma-kpi">
            <div class="ma-kpi-label">Volumen almacenado (${MONTHS[state.month - 1]})</div>
            <div class="ma-kpi-value">${fmtNum(k.month_volume_m3, 3)} m³</div>
            <div class="ma-kpi-sub">Acumulado ${year}: ${fmtNum(k.annual_volume_m3, 3)} m³</div>
          </div>
          <div class="ma-kpi">
            <div class="ma-kpi-label">Cantidad generada (${MONTHS[state.month - 1]})</div>
            <div class="ma-kpi-value">${fmtNum(k.month_quantity, 2)}</div>
            <div class="ma-kpi-sub">Acumulado ${year}: ${fmtNum(k.annual_quantity, 2)} ítems</div>
          </div>
          <div class="ma-kpi">
            <div class="ma-kpi-label">Tipos de residuos en el mes</div>
            <div class="ma-kpi-value">${fmtInt(k.month_types_count)} / ${fmtInt(data.catalog.length)}</div>
            <div class="ma-kpi-sub">${esc(ideam.label)}</div>
          </div>
        </div>

        <div class="ma-panel">
          <div class="ma-panel-head">
            <div class="ma-tabs" role="tablist">
              <button type="button" class="ma-tab ${state.respelView === 'month' ? 'is-active' : ''}" data-respel-view="month">Registros del Mes (${MONTHS[state.month - 1]})</button>
              <button type="button" class="ma-tab ${state.respelView === 'annual' ? 'is-active' : ''}" data-respel-view="annual">Consolidado Anual (Ene–Dic)</button>
            </div>
            <div style="display:flex; flex-wrap:wrap; gap:0.5rem;">
              <button type="button" id="ma-btn-export-respel" class="ma-btn-secondary">Exportar RESPEL (.xlsx)</button>
              <button type="button" id="ma-btn-new-respel" class="ma-btn-primary">+ Registrar Residuo Peligroso</button>
            </div>
          </div>

          ${state.respelView === 'month' ? monthViewHtml : annualViewHtml}
        </div>
      </div>
    `;

    header.bind(container);

    container.querySelectorAll('[data-respel-view]').forEach((b) => {
      b.addEventListener('click', () => {
        state.respelView = b.getAttribute('data-respel-view');
        renderMineroRespel(container);
      });
    });

    container.querySelectorAll('[data-respel-metric]').forEach((b) => {
      b.addEventListener('click', () => {
        state.respelMetric = b.getAttribute('data-respel-metric');
        renderMineroRespel(container);
      });
    });

    container.querySelector('#respel-filter-cat')?.addEventListener('change', (e) => {
      state.respelFilterCat = e.target.value;
      renderMineroRespel(container);
    });

    container.querySelector('#ma-btn-export-respel').addEventListener('click', () => {
      downloadWithAuth(`${getApiBase(tenant.id)}/${year}/respel/export-excel`, `RESPEL_Consolidado_${empSlug}_${year}.xlsx`);
    });

    const openRespelForm = (existingRec = null) => {
      let localCatalog = [...data.catalog];
      const defaultDate = existingRec?.storage_date || `${year}-${String(state.month).padStart(2, '0')}-${String(Math.min(new Date().getDate(), 28)).padStart(2, '0')}`;
      const selectedCatId = existingRec?.waste_catalog_id || localCatalog[0]?.id || '';
      const selectedCat = localCatalog.find((c) => c.id === selectedCatId) || localCatalog[0];

      openDrawer({
        id: 'ma-drawer-respel',
        title: existingRec ? 'Editar Registro RESPEL' : 'Registrar Residuo Peligroso',
        bodyHtml: `
          <form id="ma-form-respel" style="display:flex; flex-direction:column; gap:0.875rem;">
            <div class="ma-field">
              <div style="display:flex; align-items:center; justify-content:space-between;">
                <label for="resp-cat">Residuo Peligroso *</label>
                <button type="button" id="resp-btn-toggle-new-cat" class="ma-btn-secondary" style="min-height:1.75rem; padding:0 0.5rem; font-size:0.75rem;">+ Agregar tipo de residuo</button>
              </div>
              <select id="resp-cat" required>
                ${localCatalog.map((c) => `<option value="${esc(c.id)}" data-unit="${esc(c.default_unit_label || 'Unidades')}" ${c.id === selectedCatId ? 'selected' : ''}>${esc(c.waste_name)}${c.respel_code ? ` (${esc(c.respel_code.split(' - ')[0])})` : ''}</option>`).join('')}
              </select>
            </div>

            <!-- Popover inline del botón + para agregar nuevo tipo de residuo sin perder el formulario -->
            <div id="resp-new-cat-popover" class="ma-inline-popover hidden">
              <div style="font-size:0.8125rem; font-weight:600; color:var(--primary);">Nuevo tipo de residuo peligroso</div>
              <div class="ma-field">
                <label for="new-cat-name">Nombre del nuevo residuo *</label>
                <input id="new-cat-name" type="text" placeholder="Ej. Luminarias fluorescentes / Envases químicos">
              </div>
              <div class="ma-form-grid">
                <div class="ma-field">
                  <label for="new-cat-unit">Unidad sugerida</label>
                  <input id="new-cat-unit" type="text" placeholder="Ej. Canecas, Unidades, Bolsas" value="Unidades">
                </div>
                <div class="ma-field">
                  <label for="new-cat-code">Código corriente RESPEL</label>
                  <input id="new-cat-code" type="text" placeholder="Ej. Y29 / A1160">
                </div>
              </div>
              <div style="display:flex; justify-content:flex-end; gap:0.5rem;">
                <button type="button" id="new-cat-cancel" class="ma-btn-secondary" style="min-height:2rem;">Cancelar</button>
                <button type="button" id="new-cat-save" class="ma-btn-primary" style="min-height:2rem;">Guardar y seleccionar</button>
              </div>
            </div>

            <div class="ma-field">
              <label for="resp-date">Fecha de almacenamiento *</label>
              <input id="resp-date" type="date" value="${esc(defaultDate)}" required>
            </div>

            <div class="ma-form-grid">
              <div class="ma-field">
                <label for="resp-vol">Volumen (m³) *</label>
                <input id="resp-vol" type="number" step="0.001" min="0" value="${existingRec?.volume_m3 ?? ''}" placeholder="0.000" required>
              </div>
              <div class="ma-field">
                <label for="resp-weight">Peso (kg) *</label>
                <input id="resp-weight" type="number" step="0.01" min="0" value="${existingRec?.weight_kg ?? ''}" placeholder="0.00" required>
              </div>
            </div>

            <div class="ma-form-grid">
              <div class="ma-field">
                <label for="resp-qty">Cantidad generada *</label>
                <input id="resp-qty" type="number" step="0.01" min="0" value="${existingRec?.quantity_generated ?? ''}" placeholder="0" required>
              </div>
              <div class="ma-field">
                <label for="resp-unit">Unidad de medida</label>
                <input id="resp-unit" type="text" value="${esc(existingRec?.quantity_unit || selectedCat?.default_unit_label || 'Unidades')}">
              </div>
            </div>

            <details class="ma-details" ${existingRec?.observations || existingRec?.disposal_status === 'ENTREGADO_GESTOR_AUTORIZADO' ? 'open' : ''}>
              <summary>
                <span>Disposición final y soporte (opcional)</span>
                <span class="ma-hint">Manifiesto / certificado</span>
              </summary>
              <div class="ma-details-body" style="display:flex; flex-direction:column; gap:0.75rem;">
                <div class="ma-field">
                  <label for="resp-status">Estado de disposición</label>
                  <select id="resp-status">
                    <option value="ALMACENADO" ${(existingRec?.disposal_status || 'ALMACENADO') === 'ALMACENADO' ? 'selected' : ''}>Almacenado en acopio temporal</option>
                    <option value="ENTREGADO_GESTOR_AUTORIZADO" ${existingRec?.disposal_status === 'ENTREGADO_GESTOR_AUTORIZADO' ? 'selected' : ''}>Entregado a gestor autorizado</option>
                  </select>
                </div>
                <div class="ma-field">
                  <label for="resp-cert">Certificado / manifiesto de disposición (PDF o imagen)</label>
                  <input id="resp-cert" type="file" accept=".pdf,.png,.jpg,.jpeg">
                </div>
                <div class="ma-field">
                  <label for="resp-obs">Observaciones</label>
                  <textarea id="resp-obs" rows="2" placeholder="Gestor autorizado, lote o notas de almacenamiento...">${esc(existingRec?.observations || '')}</textarea>
                </div>
              </div>
            </details>
            <div id="resp-error" style="display:none; padding:0.625rem 0.75rem; border-radius:var(--radius); background:var(--danger-bg); color:var(--danger-fg); border:1px solid var(--danger-border); font-size:0.8125rem;"></div>
          </form>
        `,
        footerHtml: `
          <button type="button" class="ma-btn-secondary" data-close-drawer>Cancelar</button>
          <button type="button" id="ma-save-respel-label" class="ma-btn-secondary" style="border-color:var(--primary); color:var(--primary);">Guardar y Etiqueta SGA</button>
          <button type="button" id="ma-save-respel" class="ma-btn-primary">${existingRec ? 'Guardar Cambios' : 'Registrar Residuo'}</button>
        `,
        onBind(backdrop, close) {
          const catSel = backdrop.querySelector('#resp-cat');
          const unitIn = backdrop.querySelector('#resp-unit');
          const pop = backdrop.querySelector('#resp-new-cat-popover');

          catSel.addEventListener('change', () => {
            const opt = catSel.options[catSel.selectedIndex];
            if (opt?.dataset?.unit) unitIn.value = opt.dataset.unit;
          });

          backdrop.querySelector('#resp-btn-toggle-new-cat').addEventListener('click', () => {
            pop.classList.toggle('hidden');
            if (!pop.classList.contains('hidden')) backdrop.querySelector('#new-cat-name').focus();
          });
          backdrop.querySelector('#new-cat-cancel').addEventListener('click', () => pop.classList.add('hidden'));

          backdrop.querySelector('#new-cat-save').addEventListener('click', async () => {
            const name = backdrop.querySelector('#new-cat-name').value.trim();
            if (!name) return notify('Ingresa el nombre del nuevo residuo peligroso.', 'error');
            try {
              const res = await apiFetch(tenant.id, '/respel/catalog', {
                method: 'POST',
                body: {
                  waste_name: name,
                  default_unit_label: backdrop.querySelector('#new-cat-unit').value.trim() || 'Unidades',
                  respel_code: backdrop.querySelector('#new-cat-code').value.trim()
                }
              });
              const item = res.item;
              if (!localCatalog.some((c) => c.id === item.id)) {
                localCatalog.push(item);
                const opt = document.createElement('option');
                opt.value = item.id;
                opt.dataset.unit = item.default_unit_label || 'Unidades';
                opt.textContent = item.waste_name + (item.respel_code ? ` (${item.respel_code})` : '');
                catSel.appendChild(opt);
              }
              catSel.value = item.id;
              unitIn.value = item.default_unit_label || 'Unidades';
              backdrop.querySelector('#new-cat-name').value = '';
              backdrop.querySelector('#new-cat-code').value = '';
              pop.classList.add('hidden');
              notify(`Residuo "${item.waste_name}" agregado al catálogo y seleccionado.`);
            } catch (err) {
              notify(err.message, 'error');
            }
          });

          const saveRespelRecord = async (openLabelAfter = false) => {
            const errEl = backdrop.querySelector('#resp-error');
            errEl.style.display = 'none';
            const sdate = backdrop.querySelector('#resp-date').value;
            const vol = backdrop.querySelector('#resp-vol').value;
            const weight = backdrop.querySelector('#resp-weight').value;
            const qty = backdrop.querySelector('#resp-qty').value;

            if (!catSel.value || !sdate || vol === '' || weight === '' || qty === '') {
              errEl.textContent = 'Completa los campos obligatorios: residuo, fecha, volumen (m³), peso (kg) y cantidad generada.';
              errEl.style.display = 'block';
              return;
            }
            try {
              const certFile = backdrop.querySelector('#resp-cert')?.files?.[0];
              let certB64 = null;
              if (certFile) certB64 = await readFileAsBase64(certFile);
              const payload = {
                period_month: state.month,
                waste_catalog_id: catSel.value,
                storage_date: sdate,
                volume_m3: parseFloat(vol),
                weight_kg: parseFloat(weight),
                quantity_generated: parseFloat(qty),
                quantity_unit: unitIn.value.trim() || 'Unidades',
                disposal_status: backdrop.querySelector('#resp-status').value,
                observations: backdrop.querySelector('#resp-obs').value,
                certificate_base64: certB64,
                certificate_file_name: certFile?.name || null
              };
              let savedResp;
              if (existingRec) {
                savedResp = await apiFetch(tenant.id, `/${year}/respel/records/${existingRec.id}`, { method: 'PUT', body: payload });
                notify('Registro RESPEL actualizado.');
              } else {
                savedResp = await apiFetch(tenant.id, `/${year}/respel/records`, { method: 'POST', body: payload });
                notify('Residuo peligroso registrado en servidor.');
              }
              const catItem = localCatalog.find((c) => c.id === catSel.value) || null;
              const savedRec = {
                ...(savedResp?.record || payload),
                waste_name: catItem?.waste_name || existingRec?.waste_name || 'Residuo Peligroso',
                respel_code: catItem?.respel_code || existingRec?.respel_code || ''
              };
              close();
              // Si la fecha pertenece a otro mes/año, mover automáticamente a ese periodo
              const matchDate = sdate.match(/^(\d{4})-(\d{2})-/);
              if (matchDate) {
                state.year = parseInt(matchDate[1], 10);
                state.month = parseInt(matchDate[2], 10);
              }
              await renderMineroRespel(container);
              if (openLabelAfter) {
                openRespelSgaLabelModal({ record: savedRec, tenant, catalogItem: catItem });
              }
            } catch (err) {
              errEl.textContent = err.message;
              errEl.style.display = 'block';
            }
          };

          backdrop.querySelector('#ma-save-respel').addEventListener('click', () => saveRespelRecord(false));
          backdrop.querySelector('#ma-save-respel-label').addEventListener('click', () => saveRespelRecord(true));
        }
      });
    };

    container.querySelector('#ma-btn-new-respel').addEventListener('click', () => openRespelForm(null));
    container.querySelectorAll('[data-label-respel]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const rec = data.records.find((r) => r.id === btn.getAttribute('data-label-respel'));
        if (!rec) return;
        const catItem = data.catalog.find((c) => c.id === rec.waste_catalog_id) || null;
        openRespelSgaLabelModal({ record: rec, tenant, catalogItem: catItem });
      });
    });
    container.querySelectorAll('[data-edit-respel]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const rec = data.records.find((r) => r.id === btn.getAttribute('data-edit-respel'));
        if (rec) openRespelForm(rec);
      });
    });
    container.querySelectorAll('[data-del-respel]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (!confirm('¿Eliminar este registro de residuo peligroso?')) return;
        try {
          await apiFetch(tenant.id, `/${year}/respel/records/${btn.getAttribute('data-del-respel')}`, { method: 'DELETE' });
          notify('Registro RESPEL eliminado.');
          renderMineroRespel(container);
        } catch (err) {
          notify(err.message, 'error');
        }
      });
    });
  } catch (err) {
    container.innerHTML = `<div class="ma-panel"><div class="ma-empty">${esc(err.message)}</div></div>`;
  }
}
