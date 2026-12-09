// =============================================================================
// NIVEL 2: MÓDULO DE USUARIOS, ROLES Y PERMISOS DENTRO DE LA EMPRESA
// Aislamiento estricto por company_id: CRUD usuarios, credenciales, cambio de
// contraseña y matriz de permisos filtrada por los módulos del plan contratado.
// =============================================================================
import { auth } from '../auth.js';
import { store } from '../store.js';
import {
  saasFetch,
  canManageCompanyUsers,
  invalidateAccessCache,
  loadEffectiveAccess,
  ROLE_META
} from '../services/accessControl.js';

const ICONS = {
  plus: '<path d="M5 12h14"/><path d="M12 5v14"/>',
  shield: '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/><path d="m9 12 2 2 4-4"/>',
  edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
  key: '<path d="M2.586 17.414A2 2 0 0 0 2 18.828V21a1 1 0 0 0 1 1h3a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h1a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h.172a2 2 0 0 0 1.414-.586l.814-.814a6.5 6.5 0 1 0-4-4z"/><circle cx="16.5" cy="7.5" r=".5" fill="currentColor"/>',
  copy: '<rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
  trash: '<path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/>',
  chevronRight: '<path d="m9 18 6-6-6-6"/>',
  close: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  sparkles: '<path d="M12 3v3"/><path d="M12 18v3"/><path d="M3 12h3"/><path d="M18 12h3"/><path d="m5.6 5.6 2.1 2.1"/><path d="m16.3 16.3 2.1 2.1"/><path d="m18.4 5.6-2.1 2.1"/><path d="m7.7 16.3-2.1 2.1"/>'
};

function icon(name, size = 15) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ''}</svg>`;
}

function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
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

function resolveActiveCompany(container, renderCb) {
  const activeId = store.getEmpresaActivaId ? store.getEmpresaActivaId() : null;
  const empresas = store.getEmpresas ? store.getEmpresas() : [];
  if (auth.isDemo && auth.isDemo()) {
    return { id: 'emp-demo', razonSocial: 'Empresa Demo Industrial S.A.S.', nit: '900.888.777-1' };
  }
  if (!auth.isSuperAdmin()) {
    const u = auth.getUser ? auth.getUser() : null;
    const lockedId = u?.tenant_id || u?.empresaId || activeId;
    const emp = empresas.find((e) => e.id === lockedId) || store.getEmpresaActiva?.();
    if (emp) return emp;
    if (lockedId) return { id: lockedId, razonSocial: u?.razonSocial || 'Mi Empresa', nit: '' };
  }
  if (activeId === 'todas' || !activeId) {
    container.innerHTML = `
      <div class="ma-panel">
        <div class="ma-empty">
          <h2 style="margin:0; font-size:1rem; font-weight:600; color:var(--foreground);">Selecciona una empresa para administrar sus usuarios</h2>
          <p style="margin:0; max-width:34rem; font-size:0.875rem;">
            Los usuarios y su matriz de permisos pertenecen estrictamente a cada empresa. Selecciona una organización para continuar.
          </p>
          <div style="display:flex; flex-wrap:wrap; justify-content:center; gap:0.5rem; margin-top:0.5rem;">
            ${empresas.map((e) => `<button type="button" class="ma-btn-primary" data-pick-comp="${esc(e.id)}">${esc(e.razonSocial)} · NIT ${esc(e.nit || 'N/A')}</button>`).join('')}
          </div>
        </div>
      </div>
    `;
    container.querySelectorAll('[data-pick-comp]').forEach((b) => {
      b.addEventListener('click', () => {
        const cid = b.getAttribute('data-pick-comp');
        if (typeof window.cambiarEmpresaActiva === 'function') window.cambiarEmpresaActiva(cid);
        else { store.setEmpresaActivaId(cid, { silent: true }); renderCb(container); }
      });
    });
    return null;
  }
  return store.getEmpresaActiva?.() || empresas.find((e) => e.id === activeId) || { id: activeId, razonSocial: activeId, nit: '' };
}

// Normaliza un array de permisos en un mapa `module_key:option_key -> { can_view, can_edit, can_admin }`
function permsArrayToMap(list) {
  const map = {};
  (list || []).forEach((p) => {
    const k = `${p.module_key}:${p.option_key}`;
    map[k] = {
      module_key: p.module_key,
      option_key: p.option_key,
      can_view: Boolean(p.can_view),
      can_edit: Boolean(p.can_edit),
      can_admin: Boolean(p.can_admin)
    };
  });
  return map;
}

function permsMapToArray(map) {
  return Object.values(map).filter((p) => p.can_view || p.can_edit || p.can_admin);
}

// Renderizador en árbol (Acordeones por Módulo → Sub-opciones con Ver / Editar / Administrar)
function renderPermissionsTree(mountEl, enabledCatalog, permMap) {
  const openMods = new Set(enabledCatalog.map((m) => m.module_key));

  function draw() {
    if (!enabledCatalog.length) {
      mountEl.innerHTML = `
        <div class="ma-empty" style="padding:1.5rem;">
          <p style="margin:0; font-size:0.875rem;">Esta empresa no tiene módulos habilitados actualmente en su plan.</p>
        </div>
      `;
      return;
    }

    mountEl.innerHTML = `
      <div class="saas-accordion-list">
        ${enabledCatalog.map((mod) => {
          const isOpen = openMods.has(mod.module_key);
          const visibleCount = mod.options.filter((o) => permMap[`${mod.module_key}:${o.option_key}`]?.can_view).length;
          const allVisible = visibleCount === mod.options.length && mod.options.length > 0;
          return `
            <div class="saas-accordion ${isOpen ? 'is-open' : ''}">
              <div class="saas-accordion-head">
                <button type="button" class="saas-accordion-trigger" data-pt-acc="${esc(mod.module_key)}">
                  <span class="saas-accordion-chevron">${icon('chevronRight', 16)}</span>
                  <span style="min-width:0;">
                    <span style="display:block; font-size:0.875rem; font-weight:600; color:var(--foreground);">${esc(mod.name)}</span>
                    <span style="display:block; font-size:0.75rem; color:var(--muted-foreground);">${esc(mod.description)}</span>
                  </span>
                </button>
                <div style="display:flex; align-items:center; gap:0.625rem; flex-shrink:0;">
                  <span class="ma-badge ${visibleCount > 0 ? 'ok' : 'neutral'} tabular-nums">${visibleCount} / ${mod.options.length} visibles</span>
                  <label class="saas-switch" title="Mostrar u ocultar todo el módulo ${esc(mod.name)} para este usuario">
                    <input type="checkbox" data-pt-mod-all="${esc(mod.module_key)}" ${allVisible ? 'checked' : ''} aria-label="Activar todas las opciones de ${esc(mod.name)}">
                    <span class="saas-switch-track"><span class="saas-switch-thumb"></span></span>
                  </label>
                </div>
              </div>
              <div class="saas-accordion-body">
                ${mod.options.map((opt) => {
                  const key = `${mod.module_key}:${opt.option_key}`;
                  const p = permMap[key] || { can_view: false, can_edit: false, can_admin: false };
                  return `
                    <div class="saas-option-row">
                      <div style="display:flex; align-items:center; gap:0.625rem; flex:1; min-width:12rem;">
                        <label class="saas-switch" title="Visible en el menú lateral">
                          <input type="checkbox" data-pt-field="can_view" data-pt-key="${esc(key)}" ${p.can_view ? 'checked' : ''} aria-label="Acceso al menú ${esc(opt.label)}">
                          <span class="saas-switch-track"><span class="saas-switch-thumb"></span></span>
                        </label>
                        <div class="saas-option-info">
                          <div class="saas-option-name">${esc(opt.label)}</div>
                          <div class="saas-option-sub">${esc(opt.description || opt.route)}</div>
                        </div>
                      </div>
                      <div class="saas-perm-pills">
                        <label class="saas-perm-pill ${p.can_view ? 'is-on' : ''}">
                          <input type="checkbox" data-pt-field="can_view" data-pt-key="${esc(key)}" ${p.can_view ? 'checked' : ''}>
                          <span>Ver</span>
                        </label>
                        <label class="saas-perm-pill ${p.can_edit ? 'is-on' : ''}">
                          <input type="checkbox" data-pt-field="can_edit" data-pt-key="${esc(key)}" ${p.can_edit ? 'checked' : ''}>
                          <span>Crear / Editar</span>
                        </label>
                        <label class="saas-perm-pill ${p.can_admin ? 'is-on' : ''}">
                          <input type="checkbox" data-pt-field="can_admin" data-pt-key="${esc(key)}" ${p.can_admin ? 'checked' : ''}>
                          <span>Administrar</span>
                        </label>
                      </div>
                    </div>
                  `;
                }).join('')}
              </div>
            </div>
          `;
        }).join('')}
      </div>
    `;

    mountEl.querySelectorAll('[data-pt-acc]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mk = btn.getAttribute('data-pt-acc');
        if (openMods.has(mk)) openMods.delete(mk);
        else openMods.add(mk);
        draw();
      });
    });

    mountEl.querySelectorAll('[data-pt-mod-all]').forEach((chk) => {
      chk.addEventListener('change', () => {
        const mk = chk.getAttribute('data-pt-mod-all');
        const mod = enabledCatalog.find((m) => m.module_key === mk);
        if (!mod) return;
        mod.options.forEach((opt) => {
          const key = `${mk}:${opt.option_key}`;
          if (chk.checked) {
            const cur = permMap[key] || { can_edit: false, can_admin: false };
            permMap[key] = { module_key: mk, option_key: opt.option_key, can_view: true, can_edit: cur.can_edit, can_admin: cur.can_admin };
          } else {
            delete permMap[key];
          }
        });
        draw();
      });
    });

    mountEl.querySelectorAll('[data-pt-field]').forEach((chk) => {
      chk.addEventListener('change', () => {
        const field = chk.getAttribute('data-pt-field');
        const key = chk.getAttribute('data-pt-key');
        const [mk, ok] = key.split(':');
        const cur = permMap[key] || { module_key: mk, option_key: ok, can_view: false, can_edit: false, can_admin: false };

        if (field === 'can_admin') {
          cur.can_admin = chk.checked;
          if (chk.checked) { cur.can_edit = true; cur.can_view = true; }
        } else if (field === 'can_edit') {
          cur.can_edit = chk.checked;
          if (chk.checked) { cur.can_view = true; }
          else { cur.can_admin = false; }
        } else if (field === 'can_view') {
          cur.can_view = chk.checked;
          if (!chk.checked) { cur.can_edit = false; cur.can_admin = false; }
        }

        if (cur.can_view) permMap[key] = cur;
        else delete permMap[key];
        draw();
      });
    });
  }

  draw();
  return { redraw: draw };
}

// =============================================================================
// DRAWER 1: PERMISOS Y MENÚS DE UN USUARIO EXISTENTE
// =============================================================================
function openUserPermissionsDrawer(company, user, enabledCatalog, roleTemplates, onSaved) {
  const permMap = permsArrayToMap(user.permissions);

  openDrawer({
    id: 'saas-drawer-user-perms',
    title: `Permisos y menús · ${user.full_name}`,
    wide: true,
    bodyHtml: `
      <div style="display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:0.75rem; padding:0.875rem 1rem; border:1px solid var(--border); border-radius:var(--radius); background:var(--background);">
        <div>
          <div style="font-size:0.875rem; font-weight:600; color:var(--foreground);">${esc(user.full_name)} · <span style="font-family:var(--font-mono); font-size:0.8125rem; color:var(--muted-foreground);">${esc(user.email)}</span></div>
          <div class="ma-hint">Solo se muestran los módulos habilitados por Super Admin para <strong>${esc(company.name)}</strong> (Plan ${esc(company.plan_name)}).</div>
        </div>
        <button type="button" id="up-apply-template" class="ma-btn-secondary saas-btn-sm">
          ${icon('sparkles', 14)} Aplicar plantilla del Rol (${esc(user.role_label)})
        </button>
      </div>

      <div id="up-tree-mount"></div>
    `,
    footerHtml: `
      <button type="button" class="ma-btn-secondary" data-close-drawer>Cancelar</button>
      <button type="button" id="up-btn-save" class="ma-btn-primary">Guardar Cambios</button>
    `,
    onBind(root, close) {
      const mount = root.querySelector('#up-tree-mount');
      const ctrl = renderPermissionsTree(mount, enabledCatalog, permMap);

      root.querySelector('#up-apply-template')?.addEventListener('click', () => {
        const tpl = roleTemplates[user.role] || [];
        Object.keys(permMap).forEach((k) => delete permMap[k]);
        Object.assign(permMap, permsArrayToMap(tpl));
        ctrl.redraw();
        notify(`Plantilla de "${user.role_label}" aplicada. Puedes ajustar excepciones antes de guardar.`, 'info');
      });

      root.querySelector('#up-btn-save').addEventListener('click', async () => {
        const btn = root.querySelector('#up-btn-save');
        btn.disabled = true;
        btn.textContent = 'Guardando...';
        try {
          await saasFetch(`/companies/${encodeURIComponent(company.id)}/users/${encodeURIComponent(user.id)}/permissions`, {
            method: 'PUT',
            body: { permissions: permsMapToArray(permMap) }
          });
          const curUser = auth.getUser ? auth.getUser() : null;
          if (curUser && (curUser.user_id === user.id || curUser.id === user.id)) {
            invalidateAccessCache();
            await loadEffectiveAccess(company.id, true);
            if (typeof window.shellSyncDynamicNav === 'function') window.shellSyncDynamicNav();
          }
          notify(`Permisos actualizados para ${user.full_name}.`);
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
// DRAWER 2: CREAR / EDITAR USUARIO (PASO 1: DATOS/CREDENCIALES · PASO 2: MENÚS)
// =============================================================================
function openUserFormDrawer(company, existingUser, enabledCatalog, rolesObj, roleTemplates, onSaved) {
  const isEdit = Boolean(existingUser);
  let activeStep = 'datos';
  let currentRole = existingUser?.role || 'coordinator';
  const permMap = isEdit
    ? permsArrayToMap(existingUser.permissions)
    : permsArrayToMap(roleTemplates[currentRole] || []);

  openDrawer({
    id: 'saas-drawer-user-form',
    title: isEdit ? `Editar usuario · ${existingUser.full_name}` : `Crear usuario en ${company.name}`,
    wide: true,
    bodyHtml: `
      <div class="ma-tabs" role="tablist">
        <button type="button" class="ma-tab is-active" data-uf-step="datos">1. Datos y credenciales</button>
        <button type="button" class="ma-tab" data-uf-step="permisos">2. Permisos y menús</button>
      </div>

      <form id="saas-user-form" style="display:flex; flex-direction:column; gap:1rem;">
        <div id="uf-pane-datos" style="display:flex; flex-direction:column; gap:1rem;">
          <section class="comp-section-card">
            <div class="comp-section-head">
              <h4>Datos personales y laborales</h4>
            </div>
            <div class="comp-section-body" style="display:flex; flex-direction:column; gap:0.75rem;">
              <div class="ma-field">
                <label for="uf-name">Nombre completo *</label>
                <input id="uf-name" type="text" required value="${esc(existingUser?.full_name || '')}" placeholder="Ej. Andrés Felipe Rojas">
              </div>
              <div class="ma-form-grid">
                <div class="ma-field">
                  <label for="uf-doc">Documento de identidad</label>
                  <input id="uf-doc" type="text" value="${esc(existingUser?.document_id || '')}" placeholder="Ej. 1015423980" style="font-family:var(--font-mono);">
                </div>
                <div class="ma-field">
                  <label for="uf-job">Cargo / Área</label>
                  <input id="uf-job" type="text" value="${esc(existingUser?.job_title || '')}" placeholder="Ej. Coordinador Ambiental / Jefe de Planta">
                </div>
              </div>
            </div>
          </section>

          <section class="comp-section-card">
            <div class="comp-section-head">
              <h4>Datos de ingreso (Credenciales) y Rol base</h4>
            </div>
            <div class="comp-section-body" style="display:flex; flex-direction:column; gap:0.75rem;">
              <div class="ma-form-grid">
                <div class="ma-field">
                  <label for="uf-email">Correo electrónico / Usuario único *</label>
                  <input id="uf-email" type="email" required value="${esc(existingUser?.email || '')}" placeholder="usuario@empresa.com">
                </div>
                <div class="ma-field">
                  <label for="uf-role">Rol base *</label>
                  <select id="uf-role" required>
                    ${Object.entries(rolesObj).map(([rk, rmeta]) => `<option value="${esc(rk)}" ${rk === currentRole ? 'selected' : ''}>${esc(rmeta.label)}</option>`).join('')}
                  </select>
                </div>
              </div>

              ${!isEdit ? `
                <div class="ma-form-grid">
                  <div class="ma-field">
                    <label for="uf-pass">Contraseña inicial (mín. 6 caracteres) *</label>
                    <div style="display:flex; gap:0.375rem;">
                      <input id="uf-pass" type="text" required minlength="6" value="${esc(generateSecurePassword())}" style="font-family:var(--font-mono);">
                      <button type="button" id="uf-gen-pass" class="ma-btn-secondary saas-btn-sm" title="Generar contraseña segura">${icon('key', 14)}</button>
                      <button type="button" id="uf-copy-pass" class="ma-btn-secondary saas-btn-sm" title="Copiar contraseña">${icon('copy', 14)}</button>
                    </div>
                  </div>
                  <div class="ma-field">
                    <label for="uf-active">Estado de cuenta</label>
                    <select id="uf-active">
                      <option value="true" selected>Activo</option>
                      <option value="false">Inactivo</option>
                    </select>
                  </div>
                </div>
              ` : `
                <div class="ma-form-grid">
                  <div class="ma-field">
                    <label for="uf-active">Estado de cuenta</label>
                    <select id="uf-active">
                      <option value="true" ${existingUser.is_active ? 'selected' : ''}>Activo</option>
                      <option value="false" ${!existingUser.is_active ? 'selected' : ''}>Inactivo</option>
                    </select>
                  </div>
                  <div class="ma-field">
                    <label for="uf-pass">Nueva contraseña (opcional)</label>
                    <input id="uf-pass" type="text" minlength="6" placeholder="Dejar en blanco para conservar actual" style="font-family:var(--font-mono);">
                  </div>
                </div>
              `}

              <label class="comp-check-toggle" style="font-size:0.8125rem; font-weight:500;">
                <input type="checkbox" id="uf-must-change" ${(!isEdit || existingUser?.must_change_password) ? 'checked' : ''}>
                <span>Exigir cambio de contraseña en el primer inicio de sesión</span>
              </label>

              ${isEdit ? `
                <div style="padding-top:0.5rem; border-top:1px solid var(--border);">
                  <button type="button" id="uf-btn-delete" class="ma-btn-danger-ghost">${icon('trash', 14)} Eliminar usuario permanentemente</button>
                </div>
              ` : ''}
            </div>
          </section>
        </div>

        <div id="uf-pane-permisos" style="display:none; flex-direction:column; gap:0.75rem;">
          <div style="display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:0.5rem; padding:0.75rem 1rem; border:1px solid var(--border); border-radius:var(--radius); background:var(--background);">
            <span class="ma-hint">Módulos disponibles del plan <strong>${esc(company.plan_name)}</strong>. Ajusta visibilidad y nivel de permiso.</span>
            <button type="button" id="uf-apply-tpl" class="ma-btn-secondary saas-btn-sm">
              ${icon('sparkles', 14)} Aplicar plantilla del Rol
            </button>
          </div>
          <div id="uf-tree-mount"></div>
        </div>
      </form>
    `,
    footerHtml: `
      <button type="button" class="ma-btn-secondary" data-close-drawer>Cancelar</button>
      <button type="submit" form="saas-user-form" id="uf-btn-save" class="ma-btn-primary">${isEdit ? 'Guardar Cambios' : 'Crear Usuario'}</button>
    `,
    onBind(root, close) {
      const paneDatos = root.querySelector('#uf-pane-datos');
      const panePerms = root.querySelector('#uf-pane-permisos');
      const selRole = root.querySelector('#uf-role');
      const treeCtrl = renderPermissionsTree(root.querySelector('#uf-tree-mount'), enabledCatalog, permMap);

      root.querySelectorAll('[data-uf-step]').forEach((tab) => {
        tab.addEventListener('click', () => {
          activeStep = tab.getAttribute('data-uf-step');
          root.querySelectorAll('[data-uf-step]').forEach((t) => t.classList.toggle('is-active', t === tab));
          paneDatos.style.display = activeStep === 'datos' ? 'flex' : 'none';
          panePerms.style.display = activeStep === 'permisos' ? 'flex' : 'none';
        });
      });

      const applyCurrentRoleTemplate = () => {
        const tpl = roleTemplates[selRole.value] || [];
        Object.keys(permMap).forEach((k) => delete permMap[k]);
        Object.assign(permMap, permsArrayToMap(tpl));
        treeCtrl.redraw();
      };

      selRole?.addEventListener('change', () => {
        currentRole = selRole.value;
        if (!isEdit) applyCurrentRoleTemplate();
      });

      root.querySelector('#uf-apply-tpl')?.addEventListener('click', () => {
        applyCurrentRoleTemplate();
        notify('Plantilla de permisos aplicada según el rol seleccionado.', 'info');
      });

      root.querySelector('#uf-gen-pass')?.addEventListener('click', () => {
        const inp = root.querySelector('#uf-pass');
        if (inp) inp.value = generateSecurePassword();
      });

      root.querySelector('#uf-copy-pass')?.addEventListener('click', async () => {
        const val = root.querySelector('#uf-pass')?.value || '';
        if (!val) return;
        try {
          await navigator.clipboard.writeText(val);
          notify('Contraseña copiada al portapapeles.');
        } catch {
          notify('Copia la contraseña manualmente desde el campo.', 'info');
        }
      });

      root.querySelector('#uf-btn-delete')?.addEventListener('click', async () => {
        if (!window.confirm(`¿Eliminar permanentemente al usuario ${existingUser.full_name} (${existingUser.email})? Esta acción no se puede deshacer.`)) return;
        try {
          await saasFetch(`/companies/${encodeURIComponent(company.id)}/users/${encodeURIComponent(existingUser.id)}`, { method: 'DELETE' });
          notify(`Usuario ${existingUser.full_name} eliminado.`);
          close();
          onSaved();
        } catch (err) {
          notify(err.message, 'error');
        }
      });

      root.querySelector('#saas-user-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const btn = root.querySelector('#uf-btn-save');
        btn.disabled = true;
        btn.textContent = 'Guardando...';
        try {
          const basePayload = {
            full_name: root.querySelector('#uf-name').value.trim(),
            document_id: root.querySelector('#uf-doc').value.trim(),
            job_title: root.querySelector('#uf-job').value.trim(),
            email: root.querySelector('#uf-email').value.trim().toLowerCase(),
            role: selRole.value,
            is_active: root.querySelector('#uf-active').value === 'true',
            must_change_password: Boolean(root.querySelector('#uf-must-change')?.checked)
          };
          const passVal = root.querySelector('#uf-pass')?.value || '';
          if (passVal) basePayload.password = passVal;

          if (isEdit) {
            await saasFetch(`/companies/${encodeURIComponent(company.id)}/users/${encodeURIComponent(existingUser.id)}`, {
              method: 'PUT',
              body: basePayload
            });
            await saasFetch(`/companies/${encodeURIComponent(company.id)}/users/${encodeURIComponent(existingUser.id)}/permissions`, {
              method: 'PUT',
              body: { permissions: permsMapToArray(permMap) }
            });
            notify(`Usuario ${basePayload.full_name} actualizado correctamente.`);
          } else {
            basePayload.permissions = permsMapToArray(permMap);
            await saasFetch(`/companies/${encodeURIComponent(company.id)}/users`, {
              method: 'POST',
              body: basePayload
            });
            notify(`Usuario ${basePayload.full_name} creado correctamente.`);
          }
          close();
          onSaved();
        } catch (err) {
          notify(err.message, 'error');
          btn.disabled = false;
          btn.textContent = isEdit ? 'Guardar Cambios' : 'Crear Usuario';
        }
      });
    }
  });
}

// =============================================================================
// DRAWER 3: RESTABLECER CONTRASEÑA DE USUARIO
// =============================================================================
function openResetPasswordDrawer(company, user, onSaved) {
  const suggested = generateSecurePassword();
  openDrawer({
    id: 'saas-drawer-reset-pw',
    title: `Restablecer contraseña · ${user.full_name}`,
    bodyHtml: `
      <form id="saas-reset-pw-form" style="display:flex; flex-direction:column; gap:0.875rem;">
        <p class="ma-hint" style="margin:0; line-height:1.45;">
          Asigna una contraseña temporal para <strong>${esc(user.email)}</strong>. Se almacenará cifrada con PBKDF2-SHA256 en el servidor.
        </p>
        <div class="ma-field">
          <label for="rp-pass">Nueva contraseña (mín. 6 caracteres) *</label>
          <div style="display:flex; gap:0.375rem;">
            <input id="rp-pass" type="text" required minlength="6" value="${esc(suggested)}" style="font-family:var(--font-mono);">
            <button type="button" id="rp-gen" class="ma-btn-secondary saas-btn-sm" title="Generar otra">${icon('key', 14)}</button>
            <button type="button" id="rp-copy" class="ma-btn-secondary saas-btn-sm" title="Copiar">${icon('copy', 14)}</button>
          </div>
        </div>
        <label class="comp-check-toggle" style="font-size:0.8125rem; font-weight:500;">
          <input type="checkbox" id="rp-must-change" checked>
          <span>Exigir cambio de contraseña en el próximo inicio de sesión</span>
        </label>
      </form>
    `,
    footerHtml: `
      <button type="button" class="ma-btn-secondary" data-close-drawer>Cancelar</button>
      <button type="submit" form="saas-reset-pw-form" id="rp-submit" class="ma-btn-primary">Restablecer contraseña</button>
    `,
    onBind(root, close) {
      root.querySelector('#rp-gen')?.addEventListener('click', () => {
        root.querySelector('#rp-pass').value = generateSecurePassword();
      });
      root.querySelector('#rp-copy')?.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(root.querySelector('#rp-pass').value);
          notify('Contraseña copiada al portapapeles.');
        } catch { /* ignore */ }
      });
      root.querySelector('#saas-reset-pw-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const btn = root.querySelector('#rp-submit');
        btn.disabled = true;
        btn.textContent = 'Actualizando...';
        try {
          await saasFetch(`/companies/${encodeURIComponent(company.id)}/users/${encodeURIComponent(user.id)}/reset-password`, {
            method: 'POST',
            body: {
              new_password: root.querySelector('#rp-pass').value,
              must_change_password: Boolean(root.querySelector('#rp-must-change')?.checked)
            }
          });
          notify(`Contraseña restablecida para ${user.full_name}.`);
          close();
          onSaved();
        } catch (err) {
          notify(err.message, 'error');
          btn.disabled = false;
          btn.textContent = 'Restablecer contraseña';
        }
      });
    }
  });
}

// =============================================================================
// VISTA PRINCIPAL: NIVEL 2 — USUARIOS Y PERMISOS POR EMPRESA
// =============================================================================
const cuState = { tab: 'usuarios', search: '', role: 'ALL', status: 'ALL' };

export async function renderCompanyUsers(container) {
  if (!canManageCompanyUsers()) {
    container.innerHTML = `<div class="ma-panel"><div class="ma-empty">Acceso restringido a Administradores de Empresa o Super Administrador.</div></div>`;
    return;
  }

  const company = resolveActiveCompany(container, renderCompanyUsers);
  if (!company) return;

  const renderSeq = (container._cuRenderSeq = (container._cuRenderSeq || 0) + 1);
  if (!container.querySelector('.saas-root, .ma-root, .ma-topbar')) {
    container.innerHTML = `<div class="ma-panel"><div class="ma-empty">Cargando usuarios y permisos de ${esc(company.razonSocial)}...</div></div>`;
  }

  try {
    const data = await saasFetch(`/companies/${encodeURIComponent(company.id)}/users`);
    if (container._cuRenderSeq !== renderSeq) return;
    renderCompanyUsersView(container, data);
  } catch (err) {
    container.innerHTML = `<div class="ma-panel"><div class="ma-empty">Error cargando usuarios: ${esc(err.message)}</div></div>`;
  }
}

function renderCompanyUsersView(container, data) {
  const { company, enabled_catalog: enabledCatalog, roles, role_templates: roleTemplates, users } = data;
  const totalEnabledOptions = enabledCatalog.reduce((acc, m) => acc + (m.options?.length || 0), 0);
  const activeCount = users.filter((u) => u.is_active).length;

  container.innerHTML = `
    <div class="ma-root">
      <div class="ma-topbar">
        <div class="ma-title-group">
          <h1>Usuarios y permisos</h1>
          <p>${esc(company.name)} · <span class="nit">NIT ${esc(company.nit || 'N/A')}</span> · Plan <strong>${esc(company.plan_name)}</strong> (${enabledCatalog.length} módulos / ${totalEnabledOptions} opciones habilitadas)</p>
        </div>
        <div class="ma-topbar-controls">
          <div class="ma-tabs" role="tablist">
            <button type="button" class="ma-tab ${cuState.tab === 'usuarios' ? 'is-active' : ''}" data-cu-tab="usuarios">Usuarios (${users.length})</button>
            <button type="button" class="ma-tab ${cuState.tab === 'alcance' ? 'is-active' : ''}" data-cu-tab="alcance">Alcance del plan</button>
          </div>
          <button type="button" id="cu-btn-new" class="ma-btn-primary">
            ${icon('plus', 15)} Crear Usuario
          </button>
        </div>
      </div>

      <div class="ma-kpi-grid">
        <div class="ma-kpi">
          <div class="ma-kpi-label">Usuarios de la empresa</div>
          <div class="ma-kpi-value">${users.length}</div>
          <div class="ma-kpi-sub">${activeCount} activos · ${users.length - activeCount} inactivos</div>
        </div>
        <div class="ma-kpi">
          <div class="ma-kpi-label">Administradores de Empresa</div>
          <div class="ma-kpi-value">${users.filter((u) => u.role === 'company_admin').length}</div>
          <div class="ma-kpi-sub">Con gestión de cuentas y permisos</div>
        </div>
        <div class="ma-kpi">
          <div class="ma-kpi-label">Coordinadores / Operativos / Auditores</div>
          <div class="ma-kpi-value">${users.filter((u) => u.role !== 'company_admin').length}</div>
          <div class="ma-kpi-sub">Con permisos granulares por opción</div>
        </div>
        <div class="ma-kpi">
          <div class="ma-kpi-label">Módulos contratados</div>
          <div class="ma-kpi-value">${enabledCatalog.length} <span style="font-size:0.875rem; font-weight:500; color:var(--muted-foreground);">/ 5</span></div>
          <div class="ma-kpi-sub">Plan ${esc(company.plan_name)} · ${totalEnabledOptions} sub-opciones</div>
        </div>
      </div>

      ${cuState.tab === 'usuarios' ? `
        <section class="ma-panel">
          <div class="ma-panel-head">
            <div style="display:flex; align-items:center; gap:0.5rem;">
              <h2>Directorio de usuarios y credenciales</h2>
              <span id="cu-count-badge" class="ma-badge neutral tabular-nums"></span>
            </div>
            <span class="ma-hint">Aislamiento estricto: solo ves y administras cuentas de ${esc(company.name)}</span>
          </div>

          <div class="saas-filter-bar">
            <div class="ma-field">
              <label for="cu-flt-search">Buscar usuario</label>
              <input id="cu-flt-search" type="search" value="${esc(cuState.search)}" placeholder="Nombre, documento, cargo o correo...">
            </div>
            <div class="ma-field">
              <label for="cu-flt-role">Rol</label>
              <select id="cu-flt-role">
                <option value="ALL">Todos los roles</option>
                ${Object.entries(roles).map(([rk, rm]) => `<option value="${esc(rk)}" ${cuState.role === rk ? 'selected' : ''}>${esc(rm.label)}</option>`).join('')}
              </select>
            </div>
            <div class="ma-field">
              <label for="cu-flt-status">Estado</label>
              <select id="cu-flt-status">
                <option value="ALL">Todos</option>
                <option value="ACTIVE" ${cuState.status === 'ACTIVE' ? 'selected' : ''}>Activo</option>
                <option value="INACTIVE" ${cuState.status === 'INACTIVE' ? 'selected' : ''}>Inactivo</option>
              </select>
            </div>
            <button type="button" id="cu-flt-clear" class="ma-btn-secondary" style="height:2.5rem;">Limpiar</button>
          </div>

          <div id="cu-table-mount"></div>
        </section>
      ` : `
        <section class="ma-panel">
          <div class="ma-panel-head">
            <h2>Módulos habilitados para ${esc(company.name)} (Plan ${esc(company.plan_name)})</h2>
            <span class="ma-hint">Configurados por Super Admin · Definen el límite máximo asignable a tus usuarios</span>
          </div>
          <div class="ma-panel-body">
            <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(17rem, 1fr)); gap:0.875rem;">
              ${enabledCatalog.map((mod) => `
                <div class="comp-section-card">
                  <div class="comp-section-head">
                    <h4>${esc(mod.name)}</h4>
                    <span class="ma-badge ok tabular-nums">${mod.options.length} opciones</span>
                  </div>
                  <div class="comp-section-body" style="display:flex; flex-direction:column; gap:0.375rem;">
                    ${mod.options.map((o) => `<div style="font-size:0.8125rem; color:var(--foreground);">• ${esc(o.label)}</div>`).join('')}
                  </div>
                </div>
              `).join('')}
            </div>
          </div>
        </section>
      `}
    </div>
  `;

  const reload = () => renderCompanyUsers(container);

  container.querySelectorAll('[data-cu-tab]').forEach((tab) => {
    tab.addEventListener('click', () => {
      cuState.tab = tab.getAttribute('data-cu-tab');
      renderCompanyUsersView(container, data);
    });
  });

  container.querySelector('#cu-btn-new')?.addEventListener('click', () => {
    openUserFormDrawer(company, null, enabledCatalog, roles, roleTemplates, reload);
  });

  if (cuState.tab !== 'usuarios') return;

  const mount = container.querySelector('#cu-table-mount');
  const countBadge = container.querySelector('#cu-count-badge');

  function drawTable() {
    const q = cuState.search.trim().toLowerCase();
    const list = users.filter((u) => {
      if (cuState.role !== 'ALL' && u.role !== cuState.role) return false;
      if (cuState.status === 'ACTIVE' && !u.is_active) return false;
      if (cuState.status === 'INACTIVE' && u.is_active) return false;
      if (q) {
        const hay = `${u.full_name} ${u.document_id} ${u.job_title} ${u.email}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (countBadge) countBadge.textContent = `${list.length} de ${users.length}`;

    if (users.length === 0) {
      mount.innerHTML = `
        <div class="ma-empty">
          <strong style="color:var(--foreground);">Aún no hay usuarios internos creados para ${esc(company.name)}</strong>
          <p style="margin:0; max-width:34rem; font-size:0.8125rem;">
            Crea cuentas individuales para tus coordinadores, líderes de área, operativos o auditores y controla exactamente qué menús y permisos puede usar cada uno.
          </p>
          <button type="button" id="cu-empty-new" class="ma-btn-primary">${icon('plus', 15)} Crear primer usuario</button>
        </div>
      `;
      mount.querySelector('#cu-empty-new')?.addEventListener('click', () => {
        openUserFormDrawer(company, null, enabledCatalog, roles, roleTemplates, reload);
      });
      return;
    }

    if (list.length === 0) {
      mount.innerHTML = `<div class="ma-empty">Ningún usuario coincide con los filtros seleccionados.</div>`;
      return;
    }

    mount.innerHTML = `
      <div class="ma-table-wrap">
        <table class="ma-table saas-table">
          <thead>
            <tr>
              <th>Usuario y cargo</th>
              <th>Correo / Ingreso</th>
              <th>Rol</th>
              <th>Estado</th>
              <th style="text-align:right;">Acciones</th>
            </tr>
          </thead>
          <tbody>
            ${list.map((u) => {
              const rMeta = ROLE_META[u.role] || { label: u.role_label, tone: 'neutral' };
              return `
                <tr>
                  <td>
                    <div style="font-weight:600; color:var(--foreground);">${esc(u.full_name)}</div>
                    <div class="ma-hint tabular-nums">${esc(u.job_title || 'Sin cargo')}${u.document_id ? ` · ID ${esc(u.document_id)}` : ''}</div>
                  </td>
                  <td style="font-family:var(--font-mono); font-size:0.75rem;">${esc(u.email)}</td>
                  <td>
                    <span class="ma-badge ${rMeta.tone}">${esc(rMeta.label)}</span>
                    <div class="ma-hint tabular-nums" style="margin-top:0.125rem;">${u.visible_options_count} / ${totalEnabledOptions} menús</div>
                  </td>
                  <td>
                    <div style="display:flex; flex-wrap:wrap; gap:0.25rem;">
                      <span class="ma-badge ${u.is_active ? 'ok' : 'danger'}">${u.is_active ? 'Activo' : 'Inactivo'}</span>
                      ${u.must_change_password ? '<span class="ma-badge warn">Cambio clave</span>' : ''}
                    </div>
                  </td>
                  <td>
                    <div class="saas-actions-row">
                      <button type="button" class="ma-btn-primary saas-btn-sm" data-cu-perms="${esc(u.id)}">
                        ${icon('shield', 13)} Permisos
                      </button>
                      <button type="button" class="ma-btn-secondary saas-btn-sm" data-cu-edit="${esc(u.id)}">
                        ${icon('edit', 13)} Editar
                      </button>
                      <button type="button" class="ma-btn-secondary saas-btn-sm" data-cu-reset="${esc(u.id)}" title="Restablecer contraseña">
                        ${icon('key', 13)} Clave
                      </button>
                      <button type="button" class="ma-btn-secondary saas-btn-sm" data-cu-toggle="${esc(u.id)}" style="color:${u.is_active ? 'var(--danger-fg)' : 'var(--ok-fg)'};">
                        ${u.is_active ? 'Desactivar' : 'Activar'}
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

    mount.querySelectorAll('[data-cu-perms]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const u = users.find((x) => x.id === btn.getAttribute('data-cu-perms'));
        if (u) openUserPermissionsDrawer(company, u, enabledCatalog, roleTemplates, reload);
      });
    });

    mount.querySelectorAll('[data-cu-edit]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const u = users.find((x) => x.id === btn.getAttribute('data-cu-edit'));
        if (u) openUserFormDrawer(company, u, enabledCatalog, roles, roleTemplates, reload);
      });
    });

    mount.querySelectorAll('[data-cu-reset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const u = users.find((x) => x.id === btn.getAttribute('data-cu-reset'));
        if (u) openResetPasswordDrawer(company, u, reload);
      });
    });

    mount.querySelectorAll('[data-cu-toggle]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const u = users.find((x) => x.id === btn.getAttribute('data-cu-toggle'));
        if (!u) return;
        try {
          const res = await saasFetch(`/companies/${encodeURIComponent(company.id)}/users/${encodeURIComponent(u.id)}/toggle-status`, { method: 'POST' });
          notify(`Usuario ${u.full_name} ${res.is_active ? 'activado' : 'desactivado'}.`);
          reload();
        } catch (err) {
          notify(err.message, 'error');
        }
      });
    });
  }

  container.querySelector('#cu-flt-search')?.addEventListener('input', (e) => { cuState.search = e.target.value; drawTable(); });
  container.querySelector('#cu-flt-role')?.addEventListener('change', (e) => { cuState.role = e.target.value; drawTable(); });
  container.querySelector('#cu-flt-status')?.addEventListener('change', (e) => { cuState.status = e.target.value; drawTable(); });
  container.querySelector('#cu-flt-clear')?.addEventListener('click', () => {
    cuState.search = '';
    cuState.role = 'ALL';
    cuState.status = 'ALL';
    container.querySelector('#cu-flt-search').value = '';
    container.querySelector('#cu-flt-role').value = 'ALL';
    container.querySelector('#cu-flt-status').value = 'ALL';
    drawTable();
  });

  drawTable();
}
