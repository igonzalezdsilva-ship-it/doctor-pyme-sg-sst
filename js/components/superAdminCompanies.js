// =============================================================================
// NIVEL 1: MÓDULO SUPER ADMIN — GESTIÓN DE EMPRESAS, PLANES Y FEATURE FLAGS
// Administración multi-empresa SaaS: CRUD empresas, asignación de plan, creación
// automática de Administrador Inicial y matriz interactiva de módulos/sub-opciones.
// =============================================================================
import { auth } from '../auth.js';
import { store } from '../store.js';
import {
  validateFileClient,
  optimizeImageClient,
  showOptimizationFeedback,
  formatBytes
} from '../services/fileOptimizer.js';
import {
  saasFetch,
  invalidateAccessCache,
  loadEffectiveAccess,
  MODULE_CATALOG
} from '../services/accessControl.js';

const ICONS = {
  plus: '<path d="M5 12h14"/><path d="M12 5v14"/>',
  sliders: '<line x1="21" x2="14" y1="4" y2="4"/><line x1="10" x2="3" y1="4" y2="4"/><line x1="21" x2="12" y1="12" y2="12"/><line x1="8" x2="3" y1="12" y2="12"/><line x1="21" x2="16" y1="20" y2="20"/><line x1="12" x2="3" y1="20" y2="20"/><line x1="14" x2="14" y1="2" y2="6"/><line x1="8" x2="8" y1="10" y2="14"/><line x1="16" x2="16" y1="18" y2="22"/>',
  edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
  chevronRight: '<path d="m9 18 6-6-6-6"/>',
  close: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  key: '<path d="M2.586 17.414A2 2 0 0 0 2 18.828V21a1 1 0 0 0 1 1h3a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h1a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h.172a2 2 0 0 0 1.414-.586l.814-.814a6.5 6.5 0 1 0-4-4z"/><circle cx="16.5" cy="7.5" r=".5" fill="currentColor"/>',
  upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" x2="12" y1="3" y2="15"/>'
};

function icon(name, size = 15) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ''}</svg>`;
}

function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function initials(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] || 'E') + (parts[1]?.[0] || '')).toUpperCase();
}

function notify(msg, type = 'success') {
  if (typeof window.mostrarNotificacion === 'function') window.mostrarNotificacion(msg, type);
}

function generateSecurePassword() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  let out = 'DP-';
  for (let i = 0; i < 7; i += 1) {
    out += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return `${out}*`;
}

function openDrawer({ id, title, wide = false, bodyHtml, footerHtml = '', onBind }) {
  document.getElementById(id)?.remove();
  const backdrop = document.createElement('div');
  backdrop.id = id;
  backdrop.className = 'ma-drawer-backdrop';
  backdrop.innerHTML = `
    <div class="ma-drawer ${wide ? 'ma-drawer-wide' : ''}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <div class="ma-drawer-head">
        <h3>${esc(title)}</h3>
        <button type="button" class="icon-btn" data-close-drawer aria-label="Cerrar panel">${icon('close', 20)}</button>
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

function clonePlanModules(plans, planId) {
  const plan = plans.find((p) => p.id === planId) || plans[1] || plans[0];
  const defaults = plan?.default_modules || [];
  return MODULE_CATALOG.map((cat) => {
    const found = defaults.find((d) => d.module_key === cat.module_key);
    return {
      module_key: cat.module_key,
      is_enabled: Boolean(found && found.is_enabled),
      sub_options_enabled: found && found.is_enabled ? [...(found.sub_options_enabled || [])] : []
    };
  });
}

async function readLogoAsDataUrl(file) {
  await validateFileClient(file);
  const opt = await optimizeImageClient(file, 'logo');
  showOptimizationFeedback({
    ok: true,
    feedback_text: `Logo optimizado: ${formatBytes(opt.originalBytes)} → ${formatBytes(opt.compressedBytes)} (-${Math.round(opt.savingsPct)}%)`
  });
  return opt.dataUrl;
}

// Renderizador reutilizable de la Matriz de Acordeones de Feature Flags
function renderFeatureFlagsMatrix(mountEl, catalog, modulesState, onMutated) {
  const openKeys = new Set(catalog.map((c) => c.module_key));

  function draw() {
    mountEl.innerHTML = `
      <div class="saas-accordion-list">
        ${catalog.map((cat) => {
          const st = modulesState.find((m) => m.module_key === cat.module_key) || { module_key: cat.module_key, is_enabled: false, sub_options_enabled: [] };
          const totalOpts = cat.options.length;
          const activeCount = st.is_enabled ? (st.sub_options_enabled || []).length : 0;
          const isOpen = openKeys.has(cat.module_key);
          return `
            <div class="saas-accordion ${isOpen ? 'is-open' : ''} ${st.is_enabled ? '' : 'is-disabled'}" data-acc-mod="${esc(cat.module_key)}">
              <div class="saas-accordion-head">
                <button type="button" class="saas-accordion-trigger" data-acc-toggle="${esc(cat.module_key)}">
                  <span class="saas-accordion-chevron">${icon('chevronRight', 16)}</span>
                  <span style="min-width:0;">
                    <span style="display:block; font-size:0.875rem; font-weight:600; color:var(--foreground);">${esc(cat.name)}</span>
                    <span style="display:block; font-size:0.75rem; color:var(--muted-foreground);">${esc(cat.description)}</span>
                  </span>
                </button>
                <div style="display:flex; align-items:center; gap:0.625rem; flex-shrink:0;">
                  <span class="ma-badge ${st.is_enabled ? 'ok' : 'neutral'} tabular-nums">${activeCount} / ${totalOpts}</span>
                  <label class="saas-switch" title="Habilitar o deshabilitar módulo ${esc(cat.name)}">
                    <input type="checkbox" data-mod-master="${esc(cat.module_key)}" ${st.is_enabled ? 'checked' : ''} aria-label="Habilitar módulo ${esc(cat.name)}">
                    <span class="saas-switch-track"><span class="saas-switch-thumb"></span></span>
                  </label>
                </div>
              </div>
              <div class="saas-accordion-body">
                ${cat.options.map((opt) => {
                  const checked = st.is_enabled && (st.sub_options_enabled || []).includes(opt.option_key);
                  return `
                    <div class="saas-option-row">
                      <div class="saas-option-info">
                        <div class="saas-option-name">${esc(opt.label)}</div>
                        <div class="saas-option-sub">${esc(opt.description || opt.route)}</div>
                      </div>
                      <label class="saas-switch" title="Habilitar opción ${esc(opt.label)}">
                        <input type="checkbox" data-mod-opt="${esc(cat.module_key)}::${esc(opt.option_key)}" ${checked ? 'checked' : ''} aria-label="${esc(opt.label)}">
                        <span class="saas-switch-track"><span class="saas-switch-thumb"></span></span>
                      </label>
                    </div>
                  `;
                }).join('')}
              </div>
            </div>
          `;
        }).join('')}
      </div>
    `;

    mountEl.querySelectorAll('[data-acc-toggle]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mk = btn.getAttribute('data-acc-toggle');
        if (openKeys.has(mk)) openKeys.delete(mk);
        else openKeys.add(mk);
        draw();
      });
    });

    mountEl.querySelectorAll('[data-mod-master]').forEach((chk) => {
      chk.addEventListener('change', () => {
        const mk = chk.getAttribute('data-mod-master');
        const cat = catalog.find((c) => c.module_key === mk);
        let st = modulesState.find((m) => m.module_key === mk);
        if (!st) {
          st = { module_key: mk, is_enabled: false, sub_options_enabled: [] };
          modulesState.push(st);
        }
        st.is_enabled = chk.checked;
        st.sub_options_enabled = chk.checked ? cat.options.map((o) => o.option_key) : [];
        if (onMutated) onMutated();
        draw();
      });
    });

    mountEl.querySelectorAll('[data-mod-opt]').forEach((chk) => {
      chk.addEventListener('change', () => {
        const [mk, ok] = chk.getAttribute('data-mod-opt').split('::');
        let st = modulesState.find((m) => m.module_key === mk);
        if (!st) {
          st = { module_key: mk, is_enabled: false, sub_options_enabled: [] };
          modulesState.push(st);
        }
        const set = new Set(st.sub_options_enabled || []);
        if (chk.checked) {
          set.add(ok);
          st.is_enabled = true;
        } else {
          set.delete(ok);
          if (set.size === 0) st.is_enabled = false;
        }
        st.sub_options_enabled = Array.from(set);
        if (onMutated) onMutated();
        draw();
      });
    });
  }

  draw();
  return { redraw: draw };
}

async function syncAfterSaasChange() {
  invalidateAccessCache();
  try {
    await store.sincronizarConServidorFisico();
  } catch { /* ignore */ }
  await loadEffectiveAccess(null, true);
  if (typeof window.actualizarSelectorCabecera === 'function') window.actualizarSelectorCabecera();
  if (typeof window.shellSyncDynamicNav === 'function') window.shellSyncDynamicNav();
}

// =============================================================================
// DRAWER 1: PARAMETRIZACIÓN DE MÓDULOS Y PLAN (FEATURE FLAGS POR EMPRESA)
// =============================================================================
function openCompanyModulesDrawer(company, plans, catalog, onSaved) {
  let selectedPlanId = company.plan_id || 'plan-profesional';
  let isCustomized = selectedPlanId === 'plan-personalizado';
  const workingModules = catalog.map((cat) => {
    const found = (company.modules || []).find((m) => m.module_key === cat.module_key);
    return {
      module_key: cat.module_key,
      is_enabled: Boolean(found && found.is_enabled),
      sub_options_enabled: found && found.is_enabled ? [...(found.sub_options_enabled || [])] : []
    };
  });

  openDrawer({
    id: 'saas-drawer-company-modules',
    title: `Módulos y plan · ${company.name}`,
    wide: true,
    bodyHtml: `
      <section class="comp-section-card">
        <div class="comp-section-head">
          <h4>1. Plan adquirido</h4>
          <span id="ff-custom-badge" class="ma-badge ${isCustomized ? 'info' : 'ok'}">${isCustomized ? 'Configuración personalizada' : 'Plantilla de plan'}</span>
        </div>
        <div class="comp-section-body" style="display:flex; flex-direction:column; gap:0.625rem;">
          <div class="saas-plan-grid" id="ff-plan-grid">
            ${plans.map((p) => `
              <button type="button" class="saas-plan-card ${p.id === selectedPlanId ? 'is-selected' : ''}" data-pick-plan="${esc(p.id)}">
                <div class="saas-plan-title">
                  <span>${esc(p.name)}</span>
                  ${p.id === selectedPlanId ? '<span class="ma-badge ok">Activo</span>' : ''}
                </div>
                <div class="saas-plan-desc">${esc(p.description)}</div>
              </button>
            `).join('')}
          </div>
          <p class="ma-hint" style="margin:0;">
            Al elegir un plan se pre-marcan automáticamente sus módulos incluidos. Luego puedes activar o desactivar cualquier módulo o sub-opción de forma personalizada.
          </p>
        </div>
      </section>

      <section class="comp-section-card">
        <div class="comp-section-head">
          <h4>2. Matriz de módulos y sub-opciones habilitadas</h4>
          <span class="ma-hint">Efecto inmediato en el menú lateral y usuarios de la empresa</span>
        </div>
        <div class="comp-section-body" id="ff-matrix-mount"></div>
      </section>
    `,
    footerHtml: `
      <button type="button" class="ma-btn-secondary" data-close-drawer>Cancelar</button>
      <button type="button" id="ff-btn-save" class="ma-btn-primary">Guardar Cambios</button>
    `,
    onBind(root, close) {
      const mount = root.querySelector('#ff-matrix-mount');
      const customBadge = root.querySelector('#ff-custom-badge');

      const updatePlanCards = () => {
        root.querySelectorAll('[data-pick-plan]').forEach((btn) => {
          const pid = btn.getAttribute('data-pick-plan');
          const sel = pid === selectedPlanId;
          btn.classList.toggle('is-selected', sel);
          const titleRow = btn.querySelector('.saas-plan-title');
          const pObj = plans.find((x) => x.id === pid);
          if (titleRow && pObj) {
            titleRow.innerHTML = `<span>${esc(pObj.name)}</span>${sel ? '<span class="ma-badge ok">Activo</span>' : ''}`;
          }
        });
        if (customBadge) {
          customBadge.className = `ma-badge ${isCustomized ? 'info' : 'ok'}`;
          customBadge.textContent = isCustomized ? 'Personalizado por Super Admin' : 'Plantilla del plan';
        }
      };

      const matrixCtrl = renderFeatureFlagsMatrix(mount, catalog, workingModules, () => {
        isCustomized = true;
        updatePlanCards();
      });

      root.querySelectorAll('[data-pick-plan]').forEach((btn) => {
        btn.addEventListener('click', () => {
          selectedPlanId = btn.getAttribute('data-pick-plan');
          if (selectedPlanId !== 'plan-personalizado') {
            const preset = clonePlanModules(plans, selectedPlanId);
            workingModules.splice(0, workingModules.length, ...preset);
            isCustomized = false;
          } else {
            isCustomized = true;
          }
          updatePlanCards();
          matrixCtrl.redraw();
        });
      });

      root.querySelector('#ff-btn-save').addEventListener('click', async () => {
        const btn = root.querySelector('#ff-btn-save');
        btn.disabled = true;
        btn.textContent = 'Guardando...';
        try {
          await saasFetch(`/admin/companies/${encodeURIComponent(company.id)}/modules`, {
            method: 'PUT',
            body: {
              plan_id: selectedPlanId,
              modules: workingModules
            }
          });
          await syncAfterSaasChange();
          notify(`Módulos y plan actualizados para ${company.name}.`);
          close();
          onSaved();
        } catch (err) {
          notify(err.message, 'error');
          btn.disabled = false;
          btn.textContent = 'Guardar Cambios';
        }
      });
    }
  });
}

// =============================================================================
// DRAWER 2: CREAR / EDITAR EMPRESA (+ ADMINISTRADOR INICIAL EN CREACIÓN)
// =============================================================================
function openCompanyFormDrawer(existingCompany, plans, catalog, onSaved) {
  const isEdit = Boolean(existingCompany);
  let selectedPlanId = existingCompany?.plan_id || 'plan-profesional';
  let logoDataUrl = existingCompany?.logo_url || '';
  const workingModules = isEdit
    ? catalog.map((cat) => {
        const f = (existingCompany.modules || []).find((m) => m.module_key === cat.module_key);
        return { module_key: cat.module_key, is_enabled: Boolean(f && f.is_enabled), sub_options_enabled: f ? [...(f.sub_options_enabled || [])] : [] };
      })
    : clonePlanModules(plans, selectedPlanId);

  openDrawer({
    id: 'saas-drawer-company-form',
    title: isEdit ? `Editar empresa · ${existingCompany.name}` : 'Crear nueva empresa cliente',
    wide: !isEdit,
    bodyHtml: `
      <form id="saas-company-form" style="display:flex; flex-direction:column; gap:1rem;">
        <section class="comp-section-card">
          <div class="comp-section-head">
            <h4>1. Datos corporativos</h4>
            <span class="ma-hint">Identificación y contacto</span>
          </div>
          <div class="comp-section-body" style="display:flex; flex-direction:column; gap:0.875rem;">
            <div class="ma-form-grid">
              <div class="ma-field">
                <label for="cf-name">Razón social *</label>
                <input id="cf-name" type="text" required value="${esc(existingCompany?.name || '')}" placeholder="Ej. Constructora Andina S.A.S.">
              </div>
              <div class="ma-field">
                <label for="cf-nit">NIT *</label>
                <input id="cf-nit" type="text" required value="${esc(existingCompany?.nit || '')}" placeholder="Ej. 901234567-8" style="font-family:var(--font-mono);">
              </div>
            </div>

            <div class="ma-form-grid-3">
              <div class="ma-field">
                <label for="cf-email">Correo de contacto</label>
                <input id="cf-email" type="email" value="${esc(existingCompany?.contact_email || '')}" placeholder="contacto@empresa.com">
              </div>
              <div class="ma-field">
                <label for="cf-city">Ciudad</label>
                <input id="cf-city" type="text" value="${esc(existingCompany?.city || '')}" placeholder="Bogotá D.C.">
              </div>
              <div class="ma-field">
                <label for="cf-status">Estado de cuenta</label>
                <select id="cf-status">
                  <option value="ACTIVA" ${(existingCompany?.status || 'ACTIVA') === 'ACTIVA' ? 'selected' : ''}>Activa</option>
                  <option value="SUSPENDIDA" ${existingCompany?.status === 'SUSPENDIDA' ? 'selected' : ''}>Suspendida</option>
                </select>
              </div>
            </div>

            <div class="ma-form-grid">
              <div class="ma-field">
                <label for="cf-sector">Sector económico</label>
                <input id="cf-sector" type="text" value="${esc(existingCompany?.sector || '')}" placeholder="Ej. Industrial, Minería, Servicios">
              </div>
              <div class="ma-field">
                <label>Logo corporativo</label>
                <div style="display:flex; align-items:center; gap:0.625rem;">
                  <div class="saas-logo-avatar" id="cf-logo-preview">
                    ${logoDataUrl ? `<img src="${esc(logoDataUrl)}" alt="Logo">` : esc(initials(existingCompany?.name || 'DP'))}
                  </div>
                  <label class="ma-btn-secondary saas-btn-sm" style="cursor:pointer;">
                    ${icon('upload', 14)} Subir imagen
                    <input id="cf-logo-input" type="file" accept="image/*" class="hidden">
                  </label>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section class="comp-section-card">
          <div class="comp-section-head">
            <h4>2. Plan adquirido</h4>
            <span class="ma-hint">Pre-marca los módulos del plan</span>
          </div>
          <div class="comp-section-body" style="display:flex; flex-direction:column; gap:0.75rem;">
            <div class="saas-plan-grid">
              ${plans.map((p) => `
                <button type="button" class="saas-plan-card ${p.id === selectedPlanId ? 'is-selected' : ''}" data-cf-plan="${esc(p.id)}">
                  <div class="saas-plan-title">
                    <span>${esc(p.name)}</span>
                    ${p.id === selectedPlanId ? '<span class="ma-badge ok">Seleccionado</span>' : ''}
                  </div>
                  <div class="saas-plan-desc">${esc(p.description)}</div>
                </button>
              `).join('')}
            </div>
            ${!isEdit ? `<div id="cf-modules-preview-mount"></div>` : `
              <label class="comp-check-toggle" style="font-size:0.8125rem; font-weight:500;">
                <input type="checkbox" id="cf-apply-plan-defaults">
                <span>Restablecer los módulos de la empresa según la plantilla del plan seleccionado</span>
              </label>
            `}
          </div>
        </section>

        ${!isEdit ? `
          <section class="comp-section-card">
            <div class="comp-section-head">
              <h4>3. Usuario Administrador Inicial (Nivel Empresa)</h4>
              <label class="saas-switch" title="Crear usuario administrador automáticamente">
                <input type="checkbox" id="cf-create-admin" checked>
                <span class="saas-switch-track"><span class="saas-switch-thumb"></span></span>
              </label>
            </div>
            <div class="comp-section-body" id="cf-admin-fields" style="display:flex; flex-direction:column; gap:0.75rem;">
              <div class="ma-form-grid">
                <div class="ma-field">
                  <label for="cf-adm-name">Nombre completo *</label>
                  <input id="cf-adm-name" type="text" required placeholder="Ej. Carolina Méndez">
                </div>
                <div class="ma-field">
                  <label for="cf-adm-doc">Documento de identidad</label>
                  <input id="cf-adm-doc" type="text" placeholder="Ej. 1020304050" style="font-family:var(--font-mono);">
                </div>
              </div>
              <div class="ma-form-grid">
                <div class="ma-field">
                  <label for="cf-adm-email">Correo / Usuario de ingreso *</label>
                  <input id="cf-adm-email" type="email" required placeholder="admin@empresa.com">
                </div>
                <div class="ma-field">
                  <label for="cf-adm-pass">Contraseña inicial *</label>
                  <div style="display:flex; gap:0.375rem;">
                    <input id="cf-adm-pass" type="text" required minlength="6" value="${esc(generateSecurePassword())}" style="font-family:var(--font-mono);">
                    <button type="button" id="cf-gen-pass" class="ma-btn-secondary saas-btn-sm" title="Generar nueva contraseña">${icon('key', 14)}</button>
                  </div>
                </div>
              </div>
              <label class="comp-check-toggle" style="font-size:0.8125rem; font-weight:500;">
                <input type="checkbox" id="cf-adm-must-change" checked>
                <span>Exigir cambio de contraseña en el primer inicio de sesión</span>
              </label>
            </div>
          </section>
        ` : ''}
      </form>
    `,
    footerHtml: `
      <button type="button" class="ma-btn-secondary" data-close-drawer>Cancelar</button>
      <button type="submit" form="saas-company-form" id="cf-btn-save" class="ma-btn-primary">${isEdit ? 'Guardar Cambios' : 'Crear Empresa y Administrador'}</button>
    `,
    onBind(root, close) {
      let matrixCtrl = null;
      const previewMount = root.querySelector('#cf-modules-preview-mount');
      if (previewMount) {
        matrixCtrl = renderFeatureFlagsMatrix(previewMount, catalog, workingModules, () => {
          selectedPlanId = 'plan-personalizado';
          refreshPlanButtons();
        });
      }

      const refreshPlanButtons = () => {
        root.querySelectorAll('[data-cf-plan]').forEach((btn) => {
          const pid = btn.getAttribute('data-cf-plan');
          const sel = pid === selectedPlanId;
          btn.classList.toggle('is-selected', sel);
          const pObj = plans.find((x) => x.id === pid);
          const t = btn.querySelector('.saas-plan-title');
          if (t && pObj) {
            t.innerHTML = `<span>${esc(pObj.name)}</span>${sel ? '<span class="ma-badge ok">Seleccionado</span>' : ''}`;
          }
        });
      };

      root.querySelectorAll('[data-cf-plan]').forEach((btn) => {
        btn.addEventListener('click', () => {
          selectedPlanId = btn.getAttribute('data-cf-plan');
          refreshPlanButtons();
          if (matrixCtrl && selectedPlanId !== 'plan-personalizado') {
            const preset = clonePlanModules(plans, selectedPlanId);
            workingModules.splice(0, workingModules.length, ...preset);
            matrixCtrl.redraw();
          }
        });
      });

      root.querySelector('#cf-logo-input')?.addEventListener('change', async (e) => {
        const f = e.target.files?.[0];
        if (!f) return;
        try {
          logoDataUrl = await readLogoAsDataUrl(f);
          root.querySelector('#cf-logo-preview').innerHTML = `<img src="${logoDataUrl}" alt="Vista previa">`;
        } catch (err) {
          notify(err.message, 'error');
        }
      });

      root.querySelector('#cf-gen-pass')?.addEventListener('click', () => {
        const inp = root.querySelector('#cf-adm-pass');
        if (inp) inp.value = generateSecurePassword();
      });

      const chkAdm = root.querySelector('#cf-create-admin');
      const admFields = root.querySelector('#cf-admin-fields');
      chkAdm?.addEventListener('change', () => {
        const show = chkAdm.checked;
        admFields.style.display = show ? 'flex' : 'none';
        ['#cf-adm-name', '#cf-adm-email', '#cf-adm-pass'].forEach((sel) => {
          const el = root.querySelector(sel);
          if (el) el.required = show;
        });
      });

      root.querySelector('#saas-company-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const btn = root.querySelector('#cf-btn-save');
        btn.disabled = true;
        btn.textContent = 'Guardando...';
        try {
          if (isEdit) {
            await saasFetch(`/admin/companies/${encodeURIComponent(existingCompany.id)}`, {
              method: 'PUT',
              body: {
                name: root.querySelector('#cf-name').value.trim(),
                nit: root.querySelector('#cf-nit').value.trim(),
                contact_email: root.querySelector('#cf-email').value.trim(),
                city: root.querySelector('#cf-city').value.trim(),
                sector: root.querySelector('#cf-sector').value.trim(),
                status: root.querySelector('#cf-status').value,
                plan_id: selectedPlanId,
                apply_plan_defaults: Boolean(root.querySelector('#cf-apply-plan-defaults')?.checked),
                logo_url: logoDataUrl
              }
            });
            notify('Datos de la empresa actualizados correctamente.');
          } else {
            const createAdmin = Boolean(root.querySelector('#cf-create-admin')?.checked);
            const payload = {
              name: root.querySelector('#cf-name').value.trim(),
              nit: root.querySelector('#cf-nit').value.trim(),
              contact_email: root.querySelector('#cf-email').value.trim(),
              city: root.querySelector('#cf-city').value.trim(),
              sector: root.querySelector('#cf-sector').value.trim(),
              status: root.querySelector('#cf-status').value,
              plan_id: selectedPlanId,
              logo_url: logoDataUrl,
              modules: workingModules
            };
            if (createAdmin) {
              payload.initial_admin = {
                full_name: root.querySelector('#cf-adm-name').value.trim(),
                document_id: root.querySelector('#cf-adm-doc').value.trim(),
                email: root.querySelector('#cf-adm-email').value.trim(),
                password: root.querySelector('#cf-adm-pass').value,
                must_change_password: Boolean(root.querySelector('#cf-adm-must-change')?.checked)
              };
            }
            const res = await saasFetch('/admin/companies', { method: 'POST', body: payload });
            notify(
              res.initial_admin
                ? `Empresa creada junto con el administrador ${res.initial_admin.email}.`
                : 'Empresa creada correctamente.'
            );
          }
          await syncAfterSaasChange();
          close();
          onSaved();
        } catch (err) {
          notify(err.message, 'error');
          btn.disabled = false;
          btn.textContent = isEdit ? 'Guardar Cambios' : 'Crear Empresa y Administrador';
        }
      });
    }
  });
}

// =============================================================================
// VISTA PRINCIPAL: SUPER ADMIN — EMPRESAS, PLANES Y MÓDULOS
// =============================================================================
const saFilters = { search: '', plan: 'ALL', status: 'ALL' };

export async function renderSuperAdminCompanies(container) {
  if (!auth.isSuperAdmin()) {
    container.innerHTML = `<div class="ma-panel"><div class="ma-empty">Acceso exclusivo para Super Administrador.</div></div>`;
    return;
  }

  const renderSeq = (container._saRenderSeq = (container._saRenderSeq || 0) + 1);
  if (!container.querySelector('.saas-root, .ma-root, .ma-topbar')) {
    container.innerHTML = `<div class="ma-panel"><div class="ma-empty">Cargando consola Super Admin de Empresas y Planes...</div></div>`;
  }

  try {
    const data = await saasFetch('/admin/companies');
    if (container._saRenderSeq !== renderSeq) return;
    renderView(container, data);
  } catch (err) {
    container.innerHTML = `<div class="ma-panel"><div class="ma-empty">Error cargando empresas: ${esc(err.message)}</div></div>`;
  }
}

function renderView(container, data) {
  const { companies, plans, module_catalog: catalog, kpis } = data;
  const modLabelMap = Object.fromEntries(catalog.map((c) => [c.module_key, c.name]));

  container.innerHTML = `
    <div class="ma-root">
      <div class="ma-topbar">
        <div class="ma-title-group">
          <h1>Empresas y planes (Super Admin)</h1>
          <p>Nivel 1 SaaS · Crea empresas clientes, asigna su plan adquirido y parametriza los módulos y menús habilitados.</p>
        </div>
        <div class="ma-topbar-controls">
          <button type="button" id="sa-btn-new-company" class="ma-btn-primary">
            ${icon('plus', 15)} Nueva Empresa
          </button>
        </div>
      </div>

      <div class="ma-kpi-grid">
        <div class="ma-kpi">
          <div class="ma-kpi-label">Empresas registradas</div>
          <div class="ma-kpi-value">${kpis.total_companies}</div>
          <div class="ma-kpi-sub">${kpis.active_companies} activas · ${kpis.suspended_companies} suspendidas</div>
        </div>
        <div class="ma-kpi">
          <div class="ma-kpi-label">Plan Empresarial / Minero</div>
          <div class="ma-kpi-value">${(kpis.by_plan.find((b) => b.plan_id === 'plan-empresarial-minero') || {}).count || 0}</div>
          <div class="ma-kpi-sub">Con suite completa + ANM / IDEAM / CAR</div>
        </div>
        <div class="ma-kpi">
          <div class="ma-kpi-label">Planes Básico / Profesional</div>
          <div class="ma-kpi-value">${((kpis.by_plan.find((b) => b.plan_id === 'plan-basico') || {}).count || 0) + ((kpis.by_plan.find((b) => b.plan_id === 'plan-profesional') || {}).count || 0)}</div>
          <div class="ma-kpi-sub">${(kpis.by_plan.find((b) => b.plan_id === 'plan-personalizado') || {}).count || 0} en plan personalizado</div>
        </div>
        <div class="ma-kpi">
          <div class="ma-kpi-label">Usuarios internos SaaS</div>
          <div class="ma-kpi-value">${kpis.total_saas_users}</div>
          <div class="ma-kpi-sub">Administradores, coordinadores y auditores</div>
        </div>
      </div>

      <section class="ma-panel">
        <div class="ma-panel-head">
          <div style="display:flex; align-items:center; gap:0.5rem;">
            <h2>Directorio de empresas clientes</h2>
            <span id="sa-count-badge" class="ma-badge neutral tabular-nums"></span>
          </div>
          <span class="ma-hint">Deshabilitar un módulo lo oculta al instante del menú de la empresa y de sus usuarios</span>
        </div>

        <div class="saas-filter-bar">
          <div class="ma-field">
            <label for="sa-flt-search">Buscar empresa</label>
            <input id="sa-flt-search" type="search" value="${esc(saFilters.search)}" placeholder="Razón social, NIT o correo...">
          </div>
          <div class="ma-field">
            <label for="sa-flt-plan">Plan adquirido</label>
            <select id="sa-flt-plan">
              <option value="ALL">Todos los planes</option>
              ${plans.map((p) => `<option value="${esc(p.id)}" ${saFilters.plan === p.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}
            </select>
          </div>
          <div class="ma-field">
            <label for="sa-flt-status">Estado</label>
            <select id="sa-flt-status">
              <option value="ALL">Todos</option>
              <option value="ACTIVA" ${saFilters.status === 'ACTIVA' ? 'selected' : ''}>Activa</option>
              <option value="SUSPENDIDA" ${saFilters.status === 'SUSPENDIDA' ? 'selected' : ''}>Suspendida</option>
            </select>
          </div>
          <button type="button" id="sa-flt-clear" class="ma-btn-secondary" style="height:2.5rem;">Limpiar</button>
        </div>

        <div id="sa-table-mount"></div>
      </section>

      <!-- PANEL GLOBAL Y POR EMPRESA DE MÉTRICAS DE ALMACENAMIENTO Y DEDUPLICACIÓN -->
      <section class="ma-panel" id="sa-storage-metrics-panel" style="margin-top:1.25rem;">
        <div class="ma-panel-head">
          <div style="display:flex; align-items:center; gap:0.5rem;">
            <h2>Almacenamiento optimizado y deduplicación SHA-256</h2>
            <span id="sa-storage-disk-badge" class="ma-badge neutral">Cargando…</span>
          </div>
          <div style="display:flex; gap:0.5rem; flex-wrap:wrap;">
            <button type="button" id="sa-btn-refresh-storage" class="ma-btn-secondary saas-btn-sm">Actualizar métricas</button>
            <button type="button" id="sa-btn-audit-orphans" class="ma-btn-secondary saas-btn-sm">Auditar huérfanos</button>
          </div>
        </div>
        <div id="sa-storage-metrics-body" style="padding:1rem;">
          <div class="ma-hint">Consultando uso real de disco, ahorro por compresión y blobs deduplicados…</div>
        </div>
      </section>
    </div>
  `;

  const reload = () => renderSuperAdminCompanies(container);
  container.querySelector('#sa-btn-new-company')?.addEventListener('click', () => {
    openCompanyFormDrawer(null, plans, catalog, reload);
  });

  const mount = container.querySelector('#sa-table-mount');
  const countBadge = container.querySelector('#sa-count-badge');

  function drawTable() {
    const q = saFilters.search.trim().toLowerCase();
    const list = companies.filter((c) => {
      if (saFilters.plan !== 'ALL' && c.plan_id !== saFilters.plan) return false;
      if (saFilters.status !== 'ALL' && c.status !== saFilters.status) return false;
      if (q) {
        const hay = `${c.name} ${c.nit} ${c.contact_email} ${c.city}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (countBadge) countBadge.textContent = `${list.length} de ${companies.length}`;

    if (list.length === 0) {
      mount.innerHTML = `<div class="ma-empty">Ninguna empresa coincide con los filtros seleccionados.</div>`;
      return;
    }

    mount.innerHTML = `
      <div class="ma-table-wrap">
        <table class="ma-table saas-table">
          <thead>
            <tr>
              <th>Empresa</th>
              <th>Plan</th>
              <th>Módulos habilitados</th>
              <th>Estado</th>
              <th style="text-align:right;">Acciones</th>
            </tr>
          </thead>
          <tbody>
            ${list.map((c) => {
              const enabledMods = (c.modules || []).filter((m) => m.is_enabled);
              const isActiva = c.status === 'ACTIVA';
              return `
                <tr>
                  <td>
                    <div style="display:flex; align-items:center; gap:0.5rem;">
                      <div class="saas-logo-avatar">
                        ${c.logo_url ? `<img src="${esc(c.logo_url)}" alt="">` : esc(initials(c.name))}
                      </div>
                      <div style="min-width:0;">
                        <div style="font-weight:600; color:var(--foreground);">${esc(c.name)}</div>
                        <div class="ma-hint tabular-nums">NIT ${esc(c.nit || 'N/A')}</div>
                      </div>
                    </div>
                  </td>
                  <td>
                    <span class="ma-badge ${c.plan_id === 'plan-empresarial-minero' ? 'ok' : (c.plan_id === 'plan-personalizado' ? 'info' : 'neutral')}">
                      ${esc(c.plan_name)}
                    </span>
                  </td>
                  <td>
                    <div class="saas-chip-list">
                      ${enabledMods.length > 0
                        ? enabledMods.map((m) => `<span class="saas-mod-chip ${m.module_key === 'minero_ambiental' ? 'is-primary' : ''}">${esc(modLabelMap[m.module_key] || m.module_key)} (${(m.sub_options_enabled || []).length})</span>`).join('')
                        : `<span class="ma-hint">Sin módulos activos</span>`}
                    </div>
                  </td>
                  <td>
                    <span class="ma-badge ${isActiva ? 'ok' : 'danger'}">${isActiva ? 'Activa' : 'Suspendida'}</span>
                    <div class="ma-hint tabular-nums" style="margin-top:0.125rem;">${c.users_count} usuario${c.users_count === 1 ? '' : 's'}</div>
                  </td>
                  <td>
                    <div class="saas-actions-row">
                      <button type="button" class="ma-btn-primary saas-btn-sm" data-sa-modules="${esc(c.id)}">
                        ${icon('sliders', 13)} Módulos
                      </button>
                      <button type="button" class="ma-btn-secondary saas-btn-sm" data-sa-users="${esc(c.id)}" title="Gestionar usuarios de esta empresa">
                        ${icon('users', 13)} Usuarios
                      </button>
                      <button type="button" class="ma-btn-secondary saas-btn-sm" data-sa-edit="${esc(c.id)}">
                        ${icon('edit', 13)} Editar
                      </button>
                      <button type="button" class="ma-btn-secondary saas-btn-sm" data-sa-toggle="${esc(c.id)}" style="color:${isActiva ? 'var(--danger-fg)' : 'var(--ok-fg)'};">
                        ${isActiva ? 'Suspender' : 'Activar'}
                      </button>
                    </div>
                  </td>
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
      </div>
    `;

    mount.querySelectorAll('[data-sa-modules]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const comp = companies.find((x) => x.id === btn.getAttribute('data-sa-modules'));
        if (comp) openCompanyModulesDrawer(comp, plans, catalog, reload);
      });
    });

    mount.querySelectorAll('[data-sa-edit]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const comp = companies.find((x) => x.id === btn.getAttribute('data-sa-edit'));
        if (comp) openCompanyFormDrawer(comp, plans, catalog, reload);
      });
    });

    mount.querySelectorAll('[data-sa-users]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const cid = btn.getAttribute('data-sa-users');
        if (typeof window.cambiarEmpresaActiva === 'function') {
          window.cambiarEmpresaActiva(cid);
        } else {
          store.setEmpresaActivaId(cid);
        }
        window.location.hash = '#usuarios-empresa';
      });
    });

    mount.querySelectorAll('[data-sa-toggle]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const comp = companies.find((x) => x.id === btn.getAttribute('data-sa-toggle'));
        if (!comp) return;
        const nextStatus = comp.status === 'ACTIVA' ? 'SUSPENDIDA' : 'ACTIVA';
        if (!window.confirm(`¿Cambiar el estado de "${comp.name}" a ${nextStatus}?`)) return;
        try {
          await saasFetch(`/admin/companies/${encodeURIComponent(comp.id)}`, {
            method: 'PUT',
            body: { status: nextStatus }
          });
          await syncAfterSaasChange();
          notify(`Empresa ${comp.name} marcada como ${nextStatus}.`);
          reload();
        } catch (err) {
          notify(err.message, 'error');
        }
      });
    });
  }

  container.querySelector('#sa-flt-search')?.addEventListener('input', (e) => { saFilters.search = e.target.value; drawTable(); });
  container.querySelector('#sa-flt-plan')?.addEventListener('change', (e) => { saFilters.plan = e.target.value; drawTable(); });
  container.querySelector('#sa-flt-status')?.addEventListener('change', (e) => { saFilters.status = e.target.value; drawTable(); });
  container.querySelector('#sa-flt-clear')?.addEventListener('click', () => {
    saFilters.search = '';
    saFilters.plan = 'ALL';
    saFilters.status = 'ALL';
    container.querySelector('#sa-flt-search').value = '';
    container.querySelector('#sa-flt-plan').value = 'ALL';
    container.querySelector('#sa-flt-status').value = 'ALL';
    drawTable();
  });

  drawTable();

  // Cargar métricas globales y por empresa de almacenamiento (/api/storage/metrics)
  const storageBody = container.querySelector('#sa-storage-metrics-body');
  const diskBadge = container.querySelector('#sa-storage-disk-badge');

  async function loadStorageMetrics() {
    if (!storageBody) return;
    try {
      const apiPrefix = window.location.pathname.startsWith('/sst') ? '/sst' : '';
      const headers = auth.getAuthHeaders ? auth.getAuthHeaders() : {};
      const resp = await fetch(`${apiPrefix}/api/storage/metrics`, { headers });
      const data = await resp.json();
      if (!resp.ok || !data.ok) throw new Error(data.error || 'No se pudieron consultar métricas.');

      const g = data.global || {};
      const d = data.disk || {};
      if (diskBadge) {
        diskBadge.className = `ma-badge ${d.writable ? 'ok' : 'danger'}`;
        diskBadge.textContent = d.writable
          ? `${d.free_bytes ? `${formatBytes(d.free_bytes)} libres` : 'Disco escribible'}`
          : 'Disco sin escritura';
      }

      storageBody.innerHTML = `
        <div class="ma-kpi-grid" style="margin-bottom:1rem;">
          <div class="ma-kpi">
            <div class="ma-kpi-label">Espacio usado real (Storage)</div>
            <div class="ma-kpi-value tabular-nums">${formatBytes(g.real_disk_bytes)}</div>
            <div class="ma-kpi-sub">${g.unique_blobs_count || 0} blobs físicos · ${g.files_count || 0} referencias</div>
          </div>
          <div class="ma-kpi">
            <div class="ma-kpi-label">Espacio ahorrado total</div>
            <div class="ma-kpi-value tabular-nums" style="color:var(--ok-fg);">${formatBytes(g.total_saved_bytes)}</div>
            <div class="ma-kpi-sub">-${g.savings_pct || 0}% sobre ${formatBytes(g.original_bytes)} originales</div>
          </div>
          <div class="ma-kpi">
            <div class="ma-kpi-label">Deduplicación SHA-256</div>
            <div class="ma-kpi-value tabular-nums">${g.deduplicated_files_count || 0}</div>
            <div class="ma-kpi-sub">${formatBytes(g.dedup_saved_bytes)} ahorrados sin duplicar en disco</div>
          </div>
          <div class="ma-kpi">
            <div class="ma-kpi-label">BD + Respaldos (.json.gz)</div>
            <div class="ma-kpi-value tabular-nums">${formatBytes(g.database_json_bytes)}</div>
            <div class="ma-kpi-sub">${g.backups_count || 0} backups (${formatBytes(g.backups_bytes)}) · ${g.legacy_uploads_count || 0} legacy</div>
          </div>
        </div>
        ${Array.isArray(data.companies) && data.companies.length > 0 ? `
          <div class="ma-table-wrap">
            <table class="ma-table">
              <thead>
                <tr>
                  <th>Empresa</th>
                  <th style="text-align:right;">Archivos</th>
                  <th style="text-align:right;">Original</th>
                  <th style="text-align:right;">Disco real</th>
                  <th style="text-align:right;">Ahorro</th>
                  <th style="text-align:right;">Deduplicados</th>
                </tr>
              </thead>
              <tbody>
                ${data.companies.map((co) => `
                  <tr>
                    <td><strong>${esc(co.company_name || co.company_id)}</strong></td>
                    <td style="text-align:right;" class="tabular-nums">${co.files_count || 0}</td>
                    <td style="text-align:right;" class="tabular-nums">${formatBytes(co.original_bytes)}</td>
                    <td style="text-align:right;" class="tabular-nums"><strong>${formatBytes(co.real_disk_bytes)}</strong></td>
                    <td style="text-align:right; color:var(--ok-fg); font-weight:600;" class="tabular-nums">-${co.savings_pct || 0}% (${formatBytes(co.total_saved_bytes)})</td>
                    <td style="text-align:right;" class="tabular-nums">${co.deduplicated_files_count || 0}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        ` : '<div class="ma-hint">Aún no hay archivos optimizados registrados por empresa.</div>'}
      `;
    } catch (err) {
      storageBody.innerHTML = `<div class="ma-hint" style="color:var(--danger-fg);">${esc(err.message)}</div>`;
    }
  }

  container.querySelector('#sa-btn-refresh-storage')?.addEventListener('click', loadStorageMetrics);
  container.querySelector('#sa-btn-audit-orphans')?.addEventListener('click', async () => {
    try {
      const apiPrefix = window.location.pathname.startsWith('/sst') ? '/sst' : '';
      const headers = auth.getAuthHeaders ? auth.getAuthHeaders({ 'Content-Type': 'application/json' }) : { 'Content-Type': 'application/json' };
      const r1 = await fetch(`${apiPrefix}/api/storage/cleanup-orphans`, {
        method: 'POST', headers, body: JSON.stringify({ dry_run: true })
      });
      const d1 = await r1.json();
      const totalOrphans = (d1.orphan_file_ids?.length || 0) + (d1.orphan_blobs_count || 0) + (d1.orphan_disk_files?.length || 0);
      if (totalOrphans === 0) {
        notify('Auditoría limpia: 0 archivos huérfanos detectados en el disco persistente.');
        return;
      }
      if (window.confirm(`Se detectaron ${totalOrphans} archivo(s)/blob(s) huérfanos recuperables (${formatBytes(d1.reclaimable_or_freed_bytes)}). ¿Deseas liberarlos físicamente ahora?`)) {
        const r2 = await fetch(`${apiPrefix}/api/storage/cleanup-orphans`, {
          method: 'POST', headers, body: JSON.stringify({ dry_run: false })
        });
        const d2 = await r2.json();
        notify(`Limpieza completada: ${formatBytes(d2.reclaimable_or_freed_bytes)} liberados.`);
        loadStorageMetrics();
      }
    } catch (err) {
      notify(err.message, 'error');
    }
  });

  loadStorageMetrics();
}
