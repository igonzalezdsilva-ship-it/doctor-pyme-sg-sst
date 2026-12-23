// =============================================================================
// MÓDULO MINERO AMBIENTAL — OPCIÓN 5: COMPENSACIÓN AMBIENTAL (CAR)
// Plan de Compensación Ambiental 2026 (DOC-AMB-001) • AUTO DRBC No. 01216000434
// Administración, monitoreo y bitácora individual de los 400 árboles nativos.
// =============================================================================
import { store } from '../store.js';
import { auth } from '../auth.js';
import { validateFileClient, optimizeImageClient, showOptimizationFeedback, formatBytes } from '../services/fileOptimizer.js';

const ESTADOS = [
  { code: 'SANO', label: 'Sano', shortLabel: 'Sano', tone: 'ok' },
  { code: 'OBSERVACION', label: 'Estrés hídrico / Observación', shortLabel: 'Observación', tone: 'warn' },
  { code: 'PLAGA_ENFERMEDAD', label: 'Presencia de plagas/enfermedad', shortLabel: 'Plaga / Enfermedad', tone: 'danger' },
  { code: 'MUERTO', label: 'Muerto', shortLabel: 'Muerto', tone: 'danger' },
  { code: 'REPUESTO', label: 'Repuesto', shortLabel: 'Repuesto', tone: 'info' }
];

const MALEZA_TIPOS = ['Manual', 'Mecánico - Plateo'];
const RUMBO_DIRECCIONES = [
  ['', 'Dirección'],
  ['N', 'N (Norte)'],
  ['NE', 'NE (Noreste)'],
  ['E', 'E (Este)'],
  ['SE', 'SE (Sureste)'],
  ['S', 'S (Sur)'],
  ['SO', 'SO (Suroeste)'],
  ['O', 'O (Oeste)'],
  ['NO', 'NO (Noroeste)']
];
const LAT_DIRECCIONES = [
  ['N', 'N (Norte)'],
  ['S', 'S (Sur)']
];
const LON_DIRECCIONES = [
  ['O', 'O (Oeste / W)'],
  ['E', 'E (Este / E)']
];

function headingToCardinal(deg) {
  if (!Number.isFinite(deg)) return '';
  const norm = ((deg % 360) + 360) % 360;
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'];
  return dirs[Math.round(norm / 45) % 8];
}

function compareCodificacionNatural(a, b) {
  const parse = (val) => {
    const raw = String(val || '').trim().toUpperCase();
    const prefixMatch = raw.match(/^[A-ZÁÉÍÓÚÑ]+/);
    const numMatch = raw.match(/\d+/);
    return {
      prefix: prefixMatch ? prefixMatch[0] : '',
      num: numMatch ? parseInt(numMatch[0], 10) : Number.MAX_SAFE_INTEGER,
      raw
    };
  };
  const pa = parse(a?.codificacion);
  const pb = parse(b?.codificacion);
  if (pa.prefix !== pb.prefix) return pa.prefix.localeCompare(pb.prefix, 'es');
  if (pa.num !== pb.num) return pa.num - pb.num;
  return pa.raw.localeCompare(pb.raw, 'es');
}

function formatCoordenadasResumen(ind) {
  if (!ind) return '';
  const parts = [];
  const rumbo = [String(ind.rumbo_grados || '').trim(), String(ind.rumbo_direccion || '').trim()].filter(Boolean).join(' ');
  const lat = String(ind.latitud || '').trim();
  const lon = String(ind.longitud || '').trim();
  if (rumbo) parts.push(`Rumbo: ${rumbo}`);
  if (lat) parts.push(`${lat} ${ind.latitud_direccion || 'N'}`);
  if (lon) parts.push(`${lon} ${ind.longitud_direccion || 'O'}`);
  if (ind.gps_precision_m !== null && ind.gps_precision_m !== undefined && ind.gps_precision_m !== '') {
    parts.push(`±${Number(ind.gps_precision_m).toFixed(1)}m`);
  }
  return parts.join(' · ');
}

function renderCoordenadasBlocks(prefix, ind = {}) {
  const rumboVal = esc(ind.rumbo_grados || '');
  const rumboDir = String(ind.rumbo_direccion || '').toUpperCase();
  const latVal = esc(ind.latitud || '');
  const latDir = String(ind.latitud_direccion || 'N').toUpperCase();
  const lonVal = esc(ind.longitud || '');
  const lonDir = String(ind.longitud_direccion || 'O').toUpperCase();
  const precVal = ind.gps_precision_m !== null && ind.gps_precision_m !== undefined && ind.gps_precision_m !== '' ? String(ind.gps_precision_m) : '';
  const altVal = ind.gps_altitud_m !== null && ind.gps_altitud_m !== undefined && ind.gps_altitud_m !== '' ? String(ind.gps_altitud_m) : '';
  const medAtVal = esc(ind.gps_medido_at || '');

  return `
    <div style="border:1px solid var(--border); border-radius:var(--radius); padding:0.75rem; background:var(--background); display:flex; flex-direction:column; gap:0.75rem;">
      <div style="display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:0.5rem;">
        <div>
          <div style="font-size:0.75rem; font-weight:700; color:var(--foreground);">Coordenadas de siembra (Georreferenciación GPS Alta Exactitud)</div>
          <div class="ma-hint" style="margin:0;">Presiona <strong>Medir con GPS</strong> para capturar automáticamente o digita Rumbo, Latitud y Longitud.</div>
        </div>
        <div style="display:flex; align-items:center; gap:0.375rem;">
          <button type="button" id="${prefix}-btn-gps" class="ma-btn-primary" style="min-height:2rem; padding:0 0.75rem; font-size:0.75rem;">
            📡 Medir con GPS
          </button>
          <button type="button" id="${prefix}-btn-gps-stop" class="ma-btn-secondary" style="display:none; min-height:2rem; padding:0 0.625rem; font-size:0.75rem;">
            Usar lectura actual
          </button>
        </div>
      </div>

      <div id="${prefix}-gps-status" style="${precVal ? 'display:flex;' : 'display:none;'} flex-wrap:wrap; align-items:center; justify-content:space-between; gap:0.5rem; padding:0.5rem 0.625rem; border-radius:var(--radius); border:1px solid var(--border); background:var(--card); font-size:0.75rem;">
        <span id="${prefix}-gps-status-text" style="font-weight:600; color:var(--foreground);">
          ${precVal ? `✓ Registro GPS guardado · Precisión: ±${Number(precVal).toFixed(1)} m${altVal ? ` · Altitud: ${Number(altVal).toFixed(1)} m` : ''}` : ''}
        </span>
        <span id="${prefix}-gps-accuracy-badge" class="ma-badge ${precVal && Number(precVal) <= 10 ? 'ok' : 'neutral'}" style="font-family:var(--font-mono);">
          ${precVal ? `±${Number(precVal).toFixed(1)} m` : 'GPS'}
        </span>
      </div>

      <input type="hidden" id="${prefix}-gps-prec" value="${esc(precVal)}">
      <input type="hidden" id="${prefix}-gps-alt" value="${esc(altVal)}">
      <input type="hidden" id="${prefix}-gps-at" value="${medAtVal}">

      <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(12rem, 1fr)); gap:0.625rem;">
        <!-- Bloque 1: Rumbo -->
        <div style="background:var(--card); border:1px solid var(--border); border-radius:var(--radius); padding:0.625rem; display:flex; flex-direction:column; gap:0.375rem;">
          <label for="${prefix}-rumbo-val" style="font-size:0.75rem; font-weight:700; color:var(--foreground);">Rumbo</label>
          <div style="display:grid; grid-template-columns:1fr 1fr; gap:0.375rem;">
            <input id="${prefix}-rumbo-val" type="text" value="${rumboVal}" placeholder="Ej. 45°" style="font-family:var(--font-mono); min-width:0;">
            <select id="${prefix}-rumbo-dir" aria-label="Dirección del rumbo" style="min-width:0;">
              ${RUMBO_DIRECCIONES.map(([code, lbl]) => `<option value="${code}" ${rumboDir === code ? 'selected' : ''}>${esc(lbl)}</option>`).join('')}
            </select>
          </div>
        </div>

        <!-- Bloque 2: Latitud -->
        <div style="background:var(--card); border:1px solid var(--border); border-radius:var(--radius); padding:0.625rem; display:flex; flex-direction:column; gap:0.375rem;">
          <label for="${prefix}-lat-val" style="font-size:0.75rem; font-weight:700; color:var(--foreground);">Latitud</label>
          <div style="display:grid; grid-template-columns:1.35fr 0.85fr; gap:0.375rem;">
            <input id="${prefix}-lat-val" type="text" value="${latVal}" placeholder="Ej. 4.570868" style="font-family:var(--font-mono); min-width:0;">
            <select id="${prefix}-lat-dir" aria-label="Dirección de latitud" style="min-width:0;">
              ${LAT_DIRECCIONES.map(([code, lbl]) => `<option value="${code}" ${latDir === code ? 'selected' : ''}>${esc(lbl)}</option>`).join('')}
            </select>
          </div>
        </div>

        <!-- Bloque 3: Longitud -->
        <div style="background:var(--card); border:1px solid var(--border); border-radius:var(--radius); padding:0.625rem; display:flex; flex-direction:column; gap:0.375rem;">
          <label for="${prefix}-lon-val" style="font-size:0.75rem; font-weight:700; color:var(--foreground);">Longitud</label>
          <div style="display:grid; grid-template-columns:1.35fr 0.85fr; gap:0.375rem;">
            <input id="${prefix}-lon-val" type="text" value="${lonVal}" placeholder="Ej. 74.297333" style="font-family:var(--font-mono); min-width:0;">
            <select id="${prefix}-lon-dir" aria-label="Dirección de longitud" style="min-width:0;">
              ${LON_DIRECCIONES.map(([code, lbl]) => `<option value="${code}" ${lonDir === code ? 'selected' : ''}>${esc(lbl)}</option>`).join('')}
            </select>
          </div>
        </div>
      </div>
    </div>
  `;
}

function bindCoordenadasGps(root, prefix) {
  const btn = root.querySelector(`#${prefix}-btn-gps`);
  const btnStop = root.querySelector(`#${prefix}-btn-gps-stop`);
  const statusBox = root.querySelector(`#${prefix}-gps-status`);
  const statusText = root.querySelector(`#${prefix}-gps-status-text`);
  const accBadge = root.querySelector(`#${prefix}-gps-accuracy-badge`);
  if (!btn) return;

  let watchId = null;
  let timerId = null;
  let bestReading = null;
  let sampleCount = 0;
  let compassHeading = null;
  let orientationHandler = null;

  const applyReadingToForm = (reading) => {
    if (!reading) return;
    const latInput = root.querySelector(`#${prefix}-lat-val`);
    const latSel = root.querySelector(`#${prefix}-lat-dir`);
    const lonInput = root.querySelector(`#${prefix}-lon-val`);
    const lonSel = root.querySelector(`#${prefix}-lon-dir`);
    const rumboInput = root.querySelector(`#${prefix}-rumbo-val`);
    const rumboSel = root.querySelector(`#${prefix}-rumbo-dir`);
    const precInput = root.querySelector(`#${prefix}-gps-prec`);
    const altInput = root.querySelector(`#${prefix}-gps-alt`);
    const atInput = root.querySelector(`#${prefix}-gps-at`);

    if (latInput) latInput.value = Math.abs(reading.latitude).toFixed(6);
    if (latSel) latSel.value = reading.latitude >= 0 ? 'N' : 'S';
    if (lonInput) lonInput.value = Math.abs(reading.longitude).toFixed(6);
    if (lonSel) lonSel.value = reading.longitude < 0 ? 'O' : 'E';

    const effectiveHeading = Number.isFinite(reading.heading) ? reading.heading : compassHeading;
    if (Number.isFinite(effectiveHeading)) {
      const deg = Math.round(((effectiveHeading % 360) + 360) % 360);
      if (rumboInput) rumboInput.value = `${deg}°`;
      if (rumboSel) rumboSel.value = headingToCardinal(deg);
    }

    if (precInput) precInput.value = Number.isFinite(reading.accuracy) ? reading.accuracy.toFixed(1) : '';
    if (altInput) altInput.value = Number.isFinite(reading.altitude) ? reading.altitude.toFixed(1) : '';
    if (atInput) atInput.value = new Date().toISOString();
  };

  const stopMeasurement = (finalize = true) => {
    if (watchId !== null && navigator.geolocation) {
      navigator.geolocation.clearWatch(watchId);
      watchId = null;
    }
    if (timerId !== null) {
      clearTimeout(timerId);
      timerId = null;
    }
    if (orientationHandler && typeof window !== 'undefined') {
      window.removeEventListener('deviceorientationabsolute', orientationHandler);
      window.removeEventListener('deviceorientation', orientationHandler);
      orientationHandler = null;
    }
    btn.disabled = false;
    btn.textContent = '📡 Medir con GPS';
    if (btnStop) btnStop.style.display = 'none';

    if (finalize && bestReading) {
      applyReadingToForm(bestReading);
      const acc = Number(bestReading.accuracy || 0);
      const altTxt = Number.isFinite(bestReading.altitude) ? ` · Altitud: ${bestReading.altitude.toFixed(1)} m` : '';
      const hdg = Number.isFinite(bestReading.heading) ? bestReading.heading : compassHeading;
      const hdgTxt = Number.isFinite(hdg) ? ` · Rumbo: ${Math.round(((hdg % 360) + 360) % 360)}° ${headingToCardinal(hdg)}` : '';
      if (statusText) {
        statusText.textContent = `✓ Medición GPS aplicada (${sampleCount} muestra${sampleCount === 1 ? '' : 's'})${altTxt}${hdgTxt}`;
      }
      if (accBadge) {
        accBadge.textContent = `±${acc.toFixed(1)} m`;
        accBadge.className = `ma-badge ${acc <= 10 ? 'ok' : (acc <= 25 ? 'warn' : 'neutral')}`;
      }
      notify(`Coordenadas GPS cargadas al formulario (precisión ±${acc.toFixed(1)} m).`);
    }
  };

  if (btnStop) {
    btnStop.addEventListener('click', () => stopMeasurement(true));
  }

  btn.addEventListener('click', async () => {
    if (!navigator.geolocation) {
      notify('Tu navegador no soporta geolocalización GPS.', 'error');
      return;
    }
    stopMeasurement(false);
    bestReading = null;
    sampleCount = 0;
    compassHeading = null;

    // Intentar leer brújula del dispositivo (móviles/tablets) para Rumbo automático
    if (typeof window !== 'undefined') {
      try {
        if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
          await DeviceOrientationEvent.requestPermission().catch(() => {});
        }
        orientationHandler = (ev) => {
          if (typeof ev.webkitCompassHeading === 'number' && Number.isFinite(ev.webkitCompassHeading)) {
            compassHeading = ev.webkitCompassHeading;
          } else if (ev.absolute === true && typeof ev.alpha === 'number' && Number.isFinite(ev.alpha)) {
            compassHeading = (360 - ev.alpha) % 360;
          }
        };
        window.addEventListener('deviceorientationabsolute', orientationHandler);
        window.addEventListener('deviceorientation', orientationHandler);
      } catch { /* sin brújula disponible */ }
    }

    btn.disabled = true;
    btn.textContent = '📡 Midiendo GPS...';
    if (btnStop) btnStop.style.display = 'inline-flex';
    if (statusBox) statusBox.style.display = 'flex';
    if (statusText) statusText.textContent = 'Calibrando señal satelital de alta exactitud (espera unos segundos)...';
    if (accBadge) {
      accBadge.textContent = 'Buscando...';
      accBadge.className = 'ma-badge neutral';
    }

    // Límite máximo de calibración: 12 segundos tomando la muestra más exacta
    timerId = setTimeout(() => {
      if (bestReading) {
        stopMeasurement(true);
      } else {
        stopMeasurement(false);
        if (statusText) statusText.textContent = 'No se recibió señal GPS a tiempo. Verifica permisos de ubicación o inténtalo en espacio abierto.';
        notify('Tiempo agotado esperando señal GPS de alta exactitud.', 'error');
      }
    }, 12000);

    watchId = navigator.geolocation.watchPosition(
      (pos) => {
        if (!document.body.contains(btn)) {
          stopMeasurement(false);
          return;
        }
        sampleCount += 1;
        const c = pos.coords;
        const reading = {
          latitude: c.latitude,
          longitude: c.longitude,
          accuracy: c.accuracy,
          altitude: c.altitude,
          heading: c.heading
        };

        if (!bestReading || (Number.isFinite(reading.accuracy) && reading.accuracy <= bestReading.accuracy)) {
          bestReading = reading;
        }

        // Alimentar el formulario en vivo con la mejor lectura acumulada
        applyReadingToForm(bestReading);

        const acc = Number(bestReading.accuracy || 0);
        if (statusText) {
          statusText.textContent = `Calibrando GPS de alta exactitud · Muestra #${sampleCount} · Mejor precisión: ±${acc.toFixed(1)} m`;
        }
        if (accBadge) {
          accBadge.textContent = `±${acc.toFixed(1)} m`;
          accBadge.className = `ma-badge ${acc <= 10 ? 'ok' : (acc <= 25 ? 'warn' : 'neutral')}`;
        }

        // Si ya logramos alta exactitud (<= 6 m y al menos 2 muestras), cerrar automáticamente
        if (acc > 0 && acc <= 6 && sampleCount >= 2) {
          stopMeasurement(true);
        }
      },
      (err) => {
        stopMeasurement(false);
        const msg = err.code === 1
          ? 'Permiso de ubicación denegado. Habilita el GPS para este sitio en el navegador.'
          : err.code === 2
            ? 'Señal GPS no disponible. Intenta en un área despejada.'
            : `No se pudo medir con GPS: ${err.message}`;
        if (statusText) statusText.textContent = msg;
        if (accBadge) {
          accBadge.textContent = 'Error GPS';
          accBadge.className = 'ma-badge warn';
        }
        notify(msg, 'error');
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 }
    );
  });
}

function readCoordenadasValues(root, prefix) {
  const precRaw = root.querySelector(`#${prefix}-gps-prec`)?.value.trim() || '';
  const altRaw = root.querySelector(`#${prefix}-gps-alt`)?.value.trim() || '';
  return {
    rumbo_grados: root.querySelector(`#${prefix}-rumbo-val`)?.value.trim() || '',
    rumbo_direccion: root.querySelector(`#${prefix}-rumbo-dir`)?.value || '',
    latitud: root.querySelector(`#${prefix}-lat-val`)?.value.trim() || '',
    latitud_direccion: root.querySelector(`#${prefix}-lat-dir`)?.value || 'N',
    longitud: root.querySelector(`#${prefix}-lon-val`)?.value.trim() || '',
    longitud_direccion: root.querySelector(`#${prefix}-lon-dir`)?.value || 'O',
    gps_precision_m: precRaw ? parseFloat(precRaw) : null,
    gps_altitud_m: altRaw ? parseFloat(altRaw) : null,
    gps_medido_at: root.querySelector(`#${prefix}-gps-at`)?.value.trim() || null
  };
}
const PODAS_TIPOS = ['Formación', 'Sanitaria'];

const SVG_ICONS = {
  plus: '<path d="M5 12h14"/><path d="M12 5v14"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" x2="12" y1="15" y2="3"/>',
  upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" x2="12" y1="3" y2="15"/>',
  fileText: '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M10 9H8"/><path d="M16 13H8"/><path d="M16 17H8"/>',
  book: '<path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20"/>',
  camera: '<path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z"/><circle cx="12" cy="13" r="3"/>',
  trash: '<path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/>',
  close: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  tree: '<path d="M12 22v-7"/><path d="M17 15H7l5-12 5 12Z"/><path d="M15 19H9"/>',
  search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
  chevronLeft: '<path d="m15 18-6-6 6-6"/>',
  chevronRight: '<path d="m9 18 6-6-6-6"/>'
};

function icon(name, size = 16) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${SVG_ICONS[name] || ''}</svg>`;
}

const filters = {
  search: '',
  especie: 'ALL',
  estado: 'ALL',
  desde: '',
  hasta: ''
};

let lastDashboardData = null;

function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function fmtNum(v, decimals = 1) {
  const n = Number(v || 0);
  return new Intl.NumberFormat('es-CO', { minimumFractionDigits: decimals, maximumFractionDigits: decimals }).format(n);
}

function fmtInt(v) {
  return new Intl.NumberFormat('es-CO', { maximumFractionDigits: 0 }).format(Number(v || 0));
}

function todayISO() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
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

function getAuthTokenParam() {
  const h = getHeaders();
  const raw = h.Authorization || h.authorization || '';
  return raw.replace(/^Bearer\s+/i, '').trim();
}

function buildFileUrl(tenantId, key) {
  if (!key) return '';
  if (key.startsWith('data:') || key.startsWith('http://') || key.startsWith('https://')) return key;
  const q = new URLSearchParams({ key });
  const tok = getAuthTokenParam();
  if (tok && tok.length <= 600) q.set('token', tok);
  return `${getApiBase(tenantId)}/files?${q.toString()}`;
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

// Compresión máxima en navegador para los 400 árboles nativos (máx 1600px, WebP 0.76 sin EXIF/GPS)
async function compressImageFile(file, maxDim = 1600, quality = 0.76) {
  await validateFileClient(file);
  const opt = await optimizeImageClient(file, 'photo', { maxDim, quality });
  showOptimizationFeedback({
    ok: true,
    feedback_text: `Foto CAR optimizada: ${formatBytes(opt.originalBytes)} → ${formatBytes(opt.compressedBytes)} (-${Math.round(opt.savingsPct)}%)`
  });
  return { base64: opt.dataUrl, name: opt.fileName };
}

function getEstadoMeta(code) {
  return ESTADOS.find((e) => e.code === code) || ESTADOS[0];
}

function estadoBadgeHtml(code, short = false) {
  const m = getEstadoMeta(code);
  return `<span class="ma-badge ${m.tone}">${esc(short ? m.shortLabel : m.label)}</span>`;
}

function resolveTenant(container, renderCb) {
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
            El módulo de Compensación Ambiental opera por empresa. Selecciona una empresa habilitada para continuar.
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
            Activa el interruptor <strong>"¿La empresa cuenta con Licencia y Permiso de Explotación Minera?"</strong> en la configuración de la empresa para habilitar Explotación, Personal, Contable, RESPEL y Compensación.
          </p>
          <a href="#empresas" class="ma-btn-primary" style="margin-top:0.5rem;">Configurar empresa</a>
        </div>
      </div>
    `;
    return null;
  }

  return emp;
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
        <button type="button" class="icon-btn" data-close-drawer aria-label="Cerrar panel">
          ${icon('close', 20)}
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
  const onEsc = (e) => {
    if (e.key === 'Escape' && !document.getElementById('comp-lightbox')) close();
  };
  document.addEventListener('keydown', onEsc);
  backdrop.addEventListener('click', (e) => { if (e.target === backdrop) close(); });
  backdrop.querySelectorAll('[data-close-drawer]').forEach((b) => b.addEventListener('click', close));
  if (onBind) onBind(backdrop, close);
  return { backdrop, close };
}

function openLightbox(items, startIndex = 0) {
  if (!Array.isArray(items) || !items.length) return;
  document.getElementById('comp-lightbox')?.remove();
  let idx = Math.max(0, Math.min(startIndex, items.length - 1));

  const overlay = document.createElement('div');
  overlay.id = 'comp-lightbox';
  overlay.className = 'comp-lightbox-backdrop';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-label', 'Galería fotográfica CAR');

  const renderSlide = () => {
    const cur = items[idx];
    overlay.innerHTML = `
      <div style="width:min(92vw,68rem); display:flex; align-items:center; justify-content:space-between; color:#ffffff; font-size:0.8125rem;">
        <span class="tabular-nums">${idx + 1} / ${items.length}${cur.fecha ? ` · Fecha evidencia: ${esc(cur.fecha)}` : ''}</span>
        <button type="button" id="lb-close" style="display:inline-flex; align-items:center; gap:0.375rem; padding:0.375rem 0.75rem; border-radius:0.375rem; border:1px solid rgba(255,255,255,0.28); background:rgba(255,255,255,0.12); color:#ffffff; cursor:pointer; font-size:0.8125rem;">
          ${icon('close', 16)} Cerrar
        </button>
      </div>
      <div style="display:flex; align-items:center; justify-content:center; gap:0.75rem; width:100%;">
        ${items.length > 1 ? `<button type="button" id="lb-prev" aria-label="Foto anterior" style="min-width:2.5rem; min-height:2.5rem; border-radius:9999px; border:1px solid rgba(255,255,255,0.28); background:rgba(255,255,255,0.12); color:#ffffff; display:inline-flex; align-items:center; justify-content:center; cursor:pointer;">${icon('chevronLeft', 20)}</button>` : ''}
        <img class="comp-lightbox-img" src="${esc(cur.src)}" alt="${esc(cur.caption || 'Evidencia fotográfica')}">
        ${items.length > 1 ? `<button type="button" id="lb-next" aria-label="Foto siguiente" style="min-width:2.5rem; min-height:2.5rem; border-radius:9999px; border:1px solid rgba(255,255,255,0.28); background:rgba(255,255,255,0.12); color:#ffffff; display:inline-flex; align-items:center; justify-content:center; cursor:pointer;">${icon('chevronRight', 20)}</button>` : ''}
      </div>
      <div class="comp-lightbox-caption">${esc(cur.caption || '')}</div>
    `;
    overlay.querySelector('#lb-close')?.addEventListener('click', close);
    overlay.querySelector('#lb-prev')?.addEventListener('click', () => { idx = (idx - 1 + items.length) % items.length; renderSlide(); });
    overlay.querySelector('#lb-next')?.addEventListener('click', () => { idx = (idx + 1) % items.length; renderSlide(); });
  };

  const close = () => {
    document.removeEventListener('keydown', onKey);
    overlay.remove();
  };
  const onKey = (e) => {
    if (e.key === 'Escape') close();
    else if (e.key === 'ArrowLeft' && items.length > 1) { idx = (idx - 1 + items.length) % items.length; renderSlide(); }
    else if (e.key === 'ArrowRight' && items.length > 1) { idx = (idx + 1) % items.length; renderSlide(); }
  };
  overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });
  document.addEventListener('keydown', onKey);
  document.body.appendChild(overlay);
  renderSlide();
}

function renderHeightChartSvg(history) {
  if (!Array.isArray(history) || history.length < 2) {
    return `<div class="ma-hint">Registra al menos dos mediciones de altura (siembra + seguimiento en bitácora) para visualizar la curva de crecimiento semestral.</div>`;
  }
  const w = 560;
  const h = 140;
  const padL = 44;
  const padR = 38;
  const padT = 18;
  const padB = 28;
  const vals = history.map((p) => Number(p.altura_cm || 0));
  const minV = Math.max(0, Math.floor(Math.min(...vals) * 0.85));
  const maxV = Math.max(minV + 10, Math.ceil(Math.max(...vals) * 1.12));
  const spanX = w - padL - padR;
  const spanY = h - padT - padB;

  const pts = history.map((p, i) => {
    const x = padL + (history.length === 1 ? spanX / 2 : (i / (history.length - 1)) * spanX);
    const y = padT + spanY - ((Number(p.altura_cm || 0) - minV) / (maxV - minV)) * spanY;
    return { x, y, fecha: p.fecha, altura: Number(p.altura_cm || 0), origen: p.origen };
  });

  const polyline = pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const midV = Math.round((minV + maxV) / 2);

  return `
    <div class="comp-chart-box">
      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:0.375rem;">
        <span style="font-size:0.75rem; font-weight:600; color:var(--foreground);">Evolución de altura (cm)</span>
        <span class="ma-hint tabular-nums">Crecimiento total: ${(vals[vals.length - 1] - vals[0] >= 0 ? '+' : '')}${fmtNum(vals[vals.length - 1] - vals[0], 1)} cm</span>
      </div>
      <svg viewBox="0 0 ${w} ${h}" style="width:100%; height:auto; display:block;" role="img" aria-label="Evolución histórica de altura en centímetros">
        <line x1="${padL}" y1="${padT}" x2="${w - padR}" y2="${padT}" stroke="var(--border)" stroke-dasharray="3 3"/>
        <line x1="${padL}" y1="${padT + spanY / 2}" x2="${w - padR}" y2="${padT + spanY / 2}" stroke="var(--border)" stroke-dasharray="3 3"/>
        <line x1="${padL}" y1="${padT + spanY}" x2="${w - padR}" y2="${padT + spanY}" stroke="var(--border)"/>
        <text x="${padL - 6}" y="${padT + 4}" text-anchor="end" font-size="10" fill="var(--muted-foreground)">${maxV}</text>
        <text x="${padL - 6}" y="${padT + spanY / 2 + 4}" text-anchor="end" font-size="10" fill="var(--muted-foreground)">${midV}</text>
        <text x="${padL - 6}" y="${padT + spanY + 4}" text-anchor="end" font-size="10" fill="var(--muted-foreground)">${minV}</text>
        <polyline fill="none" stroke="var(--primary)" stroke-width="2.25" stroke-linejoin="round" stroke-linecap="round" points="${polyline}"/>
        ${pts.map((p, i) => {
          const anchor = i === 0 ? 'start' : (i === pts.length - 1 ? 'end' : 'middle');
          return `
          <circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="4" fill="var(--card)" stroke="var(--primary)" stroke-width="2"/>
          <text x="${p.x.toFixed(1)}" y="${(p.y - 8).toFixed(1)}" text-anchor="${anchor}" font-size="10" font-weight="600" fill="var(--foreground)">${fmtNum(p.altura, 0)} cm</text>
          ${(i === 0 || i === pts.length - 1 || pts.length <= 5) ? `<text x="${p.x.toFixed(1)}" y="${h - 6}" text-anchor="${anchor}" font-size="9.5" fill="var(--muted-foreground)">${esc(p.fecha || '')}</text>` : ''}
        `;
        }).join('')}
      </svg>
    </div>
  `;
}

// =============================================================================
// DRAWER 1: REGISTRAR NUEVO INDIVIDUO ARBÓREO
// =============================================================================
function openNewIndividualDrawer(tenant, especies, preselectedSpecies, onSaved) {
  const defaultEsp = especies.find((e) => e.especie_comun === preselectedSpecies) || especies[0] || {
    especie_comun: 'Chilco', especie_cientifica: 'Baccharis macrantha', siguiente_codigo: 'CHI-001'
  };
  let pendingPhoto = null;

  openDrawer({
    id: 'comp-drawer-new-tree',
    title: 'Registrar nuevo individuo arbóreo',
    bodyHtml: `
      <form id="comp-form-new-tree" class="comp-bitacora-form" style="display:flex; flex-direction:column; gap:1rem;">
        <div class="ma-form-grid">
          <div class="ma-field">
            <label for="nt-especie">Especie nativa *</label>
            <select id="nt-especie" required>
              ${especies.map((e) => `<option value="${esc(e.especie_comun)}" data-sci="${esc(e.especie_cientifica)}" data-next="${esc(e.siguiente_codigo || '')}" ${e.especie_comun === defaultEsp.especie_comun ? 'selected' : ''}>${esc(e.especie_comun)} (${esc(e.especie_cientifica)})</option>`).join('')}
            </select>
          </div>
          <div class="ma-field">
            <label for="nt-codigo">Codificación en campo *</label>
            <input id="nt-codigo" type="text" required value="${esc(defaultEsp.siguiente_codigo || 'CHI-001')}" placeholder="Ej. CHI-001, HAY-015" style="font-family:var(--font-mono); text-transform:uppercase;">
            <span class="ma-hint">Se sugiere automáticamente el siguiente consecutivo disponible.</span>
          </div>
        </div>

        <div class="ma-form-grid">
          <div class="ma-field">
            <label for="nt-cientifica">Nombre científico</label>
            <input id="nt-cientifica" type="text" value="${esc(defaultEsp.especie_cientifica || '')}" readonly style="background:var(--background); font-style:italic;">
          </div>
          <div class="ma-field">
            <label for="nt-fecha">Fecha de siembra *</label>
            <input id="nt-fecha" type="date" required value="${todayISO()}">
          </div>
        </div>

        <div class="ma-form-grid-3">
          <div class="ma-field">
            <label for="nt-hini">Altura inicial (cm)</label>
            <input id="nt-hini" type="number" min="0" step="0.5" value="40" placeholder="40">
          </div>
          <div class="ma-field">
            <label for="nt-hact">Altura actual (cm)</label>
            <input id="nt-hact" type="number" min="0" step="0.5" value="40" placeholder="40">
          </div>
          <div class="ma-field">
            <label for="nt-estado">Estado fitosanitario</label>
            <select id="nt-estado">
              ${ESTADOS.map((s) => `<option value="${s.code}">${esc(s.label)}</option>`).join('')}
            </select>
          </div>
        </div>

        ${renderCoordenadasBlocks('nt')}

        <div class="ma-field">
          <label for="nt-obs">Observaciones / ubicación en parcela</label>
          <textarea id="nt-obs" rows="2" placeholder="Ej. Polígono norte, tutor instalado, plateo inicial de 1 m"></textarea>
        </div>

        <div class="ma-field">
          <label>Foto principal / de siembra (opcional)</label>
          <label class="ma-dropzone" style="display:flex; flex-direction:column; align-items:center; gap:0.375rem;">
            <span style="color:var(--primary);">${icon('camera', 22)}</span>
            <span style="font-size:0.8125rem; font-weight:600; color:var(--foreground);">Tomar foto con cámara o subir imagen</span>
            <span class="ma-hint" id="nt-photo-status">JPG, PNG o WebP · Se optimiza automáticamente para evidencia CAR</span>
            <input id="nt-foto-input" type="file" accept="image/*" capture="environment" class="hidden">
          </label>
          <div id="nt-photo-preview" style="display:none; margin-top:0.5rem;"></div>
        </div>
      </form>
    `,
    footerHtml: `
      <button type="button" class="ma-btn-secondary" data-close-drawer>Cancelar</button>
      <button type="submit" form="comp-form-new-tree" id="nt-btn-save" class="ma-btn-primary">Guardar individuo</button>
    `,
    onBind(root, close) {
      const selEsp = root.querySelector('#nt-especie');
      const inpCod = root.querySelector('#nt-codigo');
      const inpSci = root.querySelector('#nt-cientifica');
      const inpHini = root.querySelector('#nt-hini');
      const inpHact = root.querySelector('#nt-hact');
      let hActTouched = false;
      let codTouched = false;

      inpCod.addEventListener('input', () => { codTouched = true; });
      inpHact.addEventListener('input', () => { hActTouched = true; });
      inpHini.addEventListener('input', () => {
        if (!hActTouched) inpHact.value = inpHini.value;
      });

      selEsp.addEventListener('change', () => {
        const opt = selEsp.selectedOptions[0];
        if (!opt) return;
        inpSci.value = opt.getAttribute('data-sci') || '';
        const nextCode = opt.getAttribute('data-next') || '';
        if (!codTouched && nextCode) inpCod.value = nextCode;
      });

      root.querySelector('#nt-foto-input').addEventListener('change', async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        try {
          pendingPhoto = await compressImageFile(file);
          root.querySelector('#nt-photo-status').textContent = `Imagen lista: ${pendingPhoto.name}`;
          const prev = root.querySelector('#nt-photo-preview');
          prev.style.display = 'flex';
          prev.style.alignItems = 'center';
          prev.style.gap = '0.75rem';
          prev.innerHTML = `
            <img src="${pendingPhoto.base64}" alt="Vista previa" style="width:4.5rem; height:4.5rem; object-fit:cover; border-radius:var(--radius); border:1px solid var(--border);">
            <button type="button" id="nt-remove-photo" class="ma-btn-danger-ghost">Quitar foto</button>
          `;
          prev.querySelector('#nt-remove-photo')?.addEventListener('click', () => {
            pendingPhoto = null;
            prev.style.display = 'none';
            prev.innerHTML = '';
            root.querySelector('#nt-photo-status').textContent = 'JPG, PNG o WebP · Se optimiza automáticamente para evidencia CAR';
          });
        } catch (err) {
          notify(err.message, 'error');
        }
      });

      bindCoordenadasGps(root, 'nt');

      root.querySelector('#comp-form-new-tree').addEventListener('submit', async (e) => {
        e.preventDefault();
        const btn = root.querySelector('#nt-btn-save');
        btn.disabled = true;
        btn.textContent = 'Guardando...';
        try {
          await apiFetch(tenant.id, '/compensacion/individuos', {
            method: 'POST',
            body: {
              codificacion: inpCod.value.trim().toUpperCase(),
              especie_comun: selEsp.value,
              especie_cientifica: inpSci.value.trim(),
              fecha_siembra: root.querySelector('#nt-fecha').value,
              altura_inicial: parseFloat(inpHini.value || '0') || 0,
              altura_actual: parseFloat(inpHact.value || inpHini.value || '0') || 0,
              estado_fitosanitario: root.querySelector('#nt-estado').value,
              ...readCoordenadasValues(root, 'nt'),
              observaciones: root.querySelector('#nt-obs').value.trim(),
              foto_principal_base64: pendingPhoto?.base64 || null,
              foto_principal_name: pendingPhoto?.name || null
            }
          });
          notify(`Individuo ${inpCod.value.trim().toUpperCase()} registrado correctamente.`);
          close();
          onSaved();
        } catch (err) {
          notify(err.message, 'error');
          btn.disabled = false;
          btn.textContent = 'Guardar individuo';
        }
      });
    }
  });
}

// =============================================================================
// DRAWER 2: CARGA MASIVA INICIAL (POR LOTE SECUENCIAL O CSV)
// =============================================================================
function openBulkImportDrawer(tenant, especies, onSaved) {
  let activeTab = 'batch';
  let csvTextLoaded = '';

  openDrawer({
    id: 'comp-drawer-bulk',
    title: 'Carga masiva de individuos arbóreos',
    bodyHtml: `
      <div class="ma-tabs" role="tablist">
        <button type="button" class="ma-tab is-active" data-bulk-tab="batch">Generar lote por especie</button>
        <button type="button" class="ma-tab" data-bulk-tab="csv">Importar archivo CSV</button>
      </div>

      <div id="bulk-pane-batch">
        <p class="ma-hint" style="margin:0 0 0.75rem;">
          Crea en un solo paso un bloque consecutivo de individuos sembrados (por ejemplo, 50 Chilcos desde <code style="font-family:var(--font-mono);">CHI-001</code> hasta <code style="font-family:var(--font-mono);">CHI-050</code>) sin sobrescribir códigos existentes.
        </p>
        <form id="comp-form-bulk-batch" style="display:flex; flex-direction:column; gap:0.875rem;">
          <div class="ma-field">
            <label for="bb-especie">Especie nativa *</label>
            <select id="bb-especie" required>
              ${especies.map((e) => `<option value="${esc(e.especie_comun)}" data-meta="${e.meta_individuos}" data-sem="${e.sembrados}" data-next="${esc(e.siguiente_codigo || '')}">${esc(e.especie_comun)} — Sembrados: ${e.sembrados} / Meta: ${e.meta_individuos}</option>`).join('')}
            </select>
          </div>
          <div class="ma-form-grid">
            <div class="ma-field">
              <label for="bb-count">Cantidad a registrar (1–200) *</label>
              <input id="bb-count" type="number" min="1" max="200" value="10" required>
            </div>
            <div class="ma-field">
              <label for="bb-fecha">Fecha de siembra *</label>
              <input id="bb-fecha" type="date" value="${todayISO()}" required>
            </div>
          </div>
          <div class="ma-form-grid">
            <div class="ma-field">
              <label for="bb-hini">Altura inicial promedio (cm)</label>
              <input id="bb-hini" type="number" min="0" step="0.5" value="40">
            </div>
            <div class="ma-field">
              <label for="bb-estado">Estado inicial</label>
              <select id="bb-estado">
                ${ESTADOS.map((s) => `<option value="${s.code}">${esc(s.label)}</option>`).join('')}
              </select>
            </div>
          </div>
          <div class="ma-field">
            <label for="bb-obs">Observación del lote (opcional)</label>
            <input id="bb-obs" type="text" placeholder="Ej. Siembra Jornada 1 — Predio Los Ochoa Mochuelo II">
          </div>
          <div id="bb-preview" class="ma-hint" style="padding:0.625rem 0.75rem; background:var(--background); border:1px solid var(--border); border-radius:var(--radius);"></div>
        </form>
      </div>

      <div id="bulk-pane-csv" style="display:none;">
        <p class="ma-hint" style="margin:0 0 0.75rem;">
          Carga un CSV con las columnas <code style="font-family:var(--font-mono);">codificacion,especie_comun,fecha_siembra,altura_inicial,altura_actual,estado_fitosanitario,observaciones</code>. Si una codificación ya existe, sus datos maestros se actualizan.
        </p>
        <div style="margin-bottom:0.75rem;">
          <button type="button" id="bb-dl-template" class="ma-btn-secondary">
            ${icon('download', 15)} Descargar plantilla CSV de ejemplo
          </button>
        </div>
        <label class="ma-dropzone" style="display:flex; flex-direction:column; align-items:center; gap:0.375rem;">
          <span style="color:var(--primary);">${icon('upload', 22)}</span>
          <span style="font-size:0.8125rem; font-weight:600; color:var(--foreground);">Seleccionar archivo CSV (.csv)</span>
          <span class="ma-hint" id="bb-csv-status">Soporta separador por coma (,) o punto y coma (;)</span>
          <input id="bb-csv-input" type="file" accept=".csv,text/csv" class="hidden">
        </label>
      </div>
    `,
    footerHtml: `
      <button type="button" class="ma-btn-secondary" data-close-drawer>Cancelar</button>
      <button type="button" id="bb-btn-submit" class="ma-btn-primary">Ejecutar carga masiva</button>
    `,
    onBind(root, close) {
      const paneBatch = root.querySelector('#bulk-pane-batch');
      const paneCsv = root.querySelector('#bulk-pane-csv');
      const selEsp = root.querySelector('#bb-especie');
      const inpCount = root.querySelector('#bb-count');
      const prevEl = root.querySelector('#bb-preview');

      const updatePreview = () => {
        const opt = selEsp.selectedOptions[0];
        if (!opt) return;
        const nextCode = opt.getAttribute('data-next') || 'ARB-001';
        const cnt = Math.max(1, Math.min(200, parseInt(inpCount.value || '1', 10) || 1));
        prevEl.textContent = `Se crearán ${cnt} individuo(s) de ${selEsp.value} iniciando en ${nextCode}.`;
      };
      selEsp.addEventListener('change', updatePreview);
      inpCount.addEventListener('input', updatePreview);
      updatePreview();

      root.querySelectorAll('[data-bulk-tab]').forEach((tab) => {
        tab.addEventListener('click', () => {
          activeTab = tab.getAttribute('data-bulk-tab');
          root.querySelectorAll('[data-bulk-tab]').forEach((t) => t.classList.toggle('is-active', t === tab));
          paneBatch.style.display = activeTab === 'batch' ? 'block' : 'none';
          paneCsv.style.display = activeTab === 'csv' ? 'block' : 'none';
        });
      });

      root.querySelector('#bb-dl-template').addEventListener('click', () => {
        const csv = [
          'codificacion,especie_comun,fecha_siembra,altura_inicial,altura_actual,estado_fitosanitario,observaciones',
          `CHI-001,Chilco,${todayISO()},40,40,SANO,Siembra inicial sector norte`,
          `HAY-001,Hayuelo,${todayISO()},35,35,SANO,Siembra inicial sector norte`,
          `CHC-001,Chicalá,${todayISO()},45,45,SANO,Siembra inicial sector central`,
          `ALI-001,Aliso,${todayISO()},50,50,SANO,Siembra inicial ronda quebrada`,
          `CHL-001,Chilca,${todayISO()},35,35,SANO,Siembra inicial borde sur`
        ].join('\n');
        const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'Plantilla_Compensacion_CAR_400_Arboles.csv';
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
      });

      root.querySelector('#bb-csv-input').addEventListener('change', (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
          csvTextLoaded = String(reader.result || '');
          const lines = csvTextLoaded.trim().split(/\r?\n/).length - 1;
          root.querySelector('#bb-csv-status').textContent = `${file.name} (${Math.max(0, lines)} filas detectadas)`;
        };
        reader.readAsText(file, 'UTF-8');
      });

      root.querySelector('#bb-btn-submit').addEventListener('click', async () => {
        const btn = root.querySelector('#bb-btn-submit');
        btn.disabled = true;
        btn.textContent = 'Procesando...';
        try {
          let payload;
          if (activeTab === 'batch') {
            payload = {
              mode: 'batch',
              especie_comun: selEsp.value,
              count: parseInt(inpCount.value || '1', 10) || 1,
              fecha_siembra: root.querySelector('#bb-fecha').value,
              altura_inicial: parseFloat(root.querySelector('#bb-hini').value || '0') || 0,
              estado_fitosanitario: root.querySelector('#bb-estado').value,
              observaciones: root.querySelector('#bb-obs').value.trim()
            };
          } else {
            if (!csvTextLoaded.trim()) {
              throw new Error('Selecciona primero un archivo CSV.');
            }
            payload = { mode: 'csv', csv_text: csvTextLoaded };
          }
          const resp = await apiFetch(tenant.id, '/compensacion/individuos/bulk', {
            method: 'POST',
            body: payload
          });
          notify(`Carga completada: ${resp.created_count} creados, ${resp.updated_count} actualizados.`);
          close();
          onSaved();
        } catch (err) {
          notify(err.message, 'error');
          btn.disabled = false;
          btn.textContent = 'Ejecutar carga masiva';
        }
      });
    }
  });
}

// =============================================================================
// DRAWER 3: FICHA MAESTRA Y BITÁCORA HISTÓRICA INDIVIDUAL
// =============================================================================
async function openIndividualBitacoraDrawer(tenant, indId, especies, onChanged) {
  const { backdrop, close } = openDrawer({
    id: 'comp-drawer-bitacora',
    title: 'Ficha y bitácora individual',
    wide: true,
    bodyHtml: `<div class="ma-empty">Cargando ficha y bitácora histórica...</div>`
  });

  const bodyEl = backdrop.querySelector('.ma-drawer-body');
  const titleEl = backdrop.querySelector('.ma-drawer-head h3');

  let showNewEntryForm = false;
  let pendingEntryPhotos = [];
  let pendingMainPhoto = null;

  async function loadAndRender() {
    try {
      const data = await apiFetch(tenant.id, `/compensacion/individuos/${encodeURIComponent(indId)}/bitacora`);
      const ind = data.individuo;
      const entries = data.bitacora || [];
      const history = data.altura_historia || [];
      const currentUser = auth.getUser ? auth.getUser() : null;
      const defaultResponsable = currentUser?.nombre || currentUser?.email || '';

      titleEl.textContent = `${ind.codificacion} · ${ind.especie_comun}`;
      const mainPhotoSrc = ind.foto_principal_url ? buildFileUrl(tenant.id, ind.foto_principal_url) : '';

      bodyEl.innerHTML = `
        <!-- SECCIÓN 1: DATOS MAESTROS DEL INDIVIDUO -->
        <section class="comp-section-card">
          <div class="comp-section-head">
            <h4>1. Datos maestros del individuo</h4>
            <div style="display:flex; align-items:center; gap:0.5rem;">
              ${estadoBadgeHtml(ind.estado_fitosanitario)}
              ${ind.estado_reposicion ? '<span class="ma-badge info">Con historial de reposición</span>' : ''}
            </div>
          </div>
          <div class="comp-section-body" style="display:flex; flex-direction:column; gap:1rem;">
            <div style="display:flex; flex-wrap:wrap; gap:1rem; align-items:center;">
              <div class="comp-avatar-photo" id="bit-main-photo-box" title="${mainPhotoSrc ? 'Clic para ampliar foto principal' : 'Sin foto de siembra'}">
                ${mainPhotoSrc
                  ? `<img src="${esc(mainPhotoSrc)}" alt="Foto principal ${esc(ind.codificacion)}">`
                  : icon('tree', 28)}
              </div>
              <div style="flex:1; min-width:14rem; display:flex; flex-direction:column; gap:0.375rem;">
                <div style="display:flex; flex-wrap:wrap; align-items:baseline; gap:0.5rem;">
                  <span class="comp-code" style="font-size:1rem;">${esc(ind.codificacion)}</span>
                  <span style="font-weight:600; color:var(--foreground);">${esc(ind.especie_comun)}</span>
                  <span class="comp-sci">${esc(ind.especie_cientifica)}</span>
                </div>
                <div class="ma-hint tabular-nums">
                  Siembra: <strong>${esc(ind.fecha_siembra || '—')}</strong> · Altura inicial: <strong>${fmtNum(ind.altura_inicial, 1)} cm</strong> · Altura actual: <strong>${fmtNum(ind.altura_actual, 1)} cm</strong>
                </div>
                <div style="display:flex; flex-wrap:wrap; gap:0.5rem; margin-top:0.25rem;">
                  <label class="ma-btn-secondary" style="min-height:2rem; padding:0 0.625rem; font-size:0.75rem; cursor:pointer;">
                    ${icon('camera', 14)} ${mainPhotoSrc ? 'Cambiar foto principal' : 'Subir foto de siembra'}
                    <input id="bit-main-foto-input" type="file" accept="image/*" capture="environment" class="hidden">
                  </label>
                  <span id="bit-main-foto-label" class="ma-hint" style="align-self:center;"></span>
                </div>
              </div>
            </div>

            ${renderHeightChartSvg(history)}

            <form id="bit-form-master" class="comp-bitacora-form" style="display:flex; flex-direction:column; gap:0.75rem;">
              <div class="ma-form-grid-3">
                <div class="ma-field">
                  <label for="bm-codigo">Codificación *</label>
                  <input id="bm-codigo" type="text" required value="${esc(ind.codificacion)}" style="font-family:var(--font-mono); text-transform:uppercase;">
                </div>
                <div class="ma-field">
                  <label for="bm-especie">Especie *</label>
                  <select id="bm-especie" required>
                    ${especies.map((e) => `<option value="${esc(e.especie_comun)}" data-sci="${esc(e.especie_cientifica)}" ${e.especie_comun.toLowerCase() === String(ind.especie_comun || '').toLowerCase() ? 'selected' : ''}>${esc(e.especie_comun)}</option>`).join('')}
                    ${!especies.some((e) => e.especie_comun.toLowerCase() === String(ind.especie_comun || '').toLowerCase()) ? `<option value="${esc(ind.especie_comun)}" data-sci="${esc(ind.especie_cientifica)}" selected>${esc(ind.especie_comun)}</option>` : ''}
                  </select>
                </div>
                <div class="ma-field">
                  <label for="bm-cientifica">Nombre científico</label>
                  <input id="bm-cientifica" type="text" value="${esc(ind.especie_cientifica)}" style="font-style:italic;">
                </div>
              </div>
              <div class="ma-form-grid-3">
                <div class="ma-field">
                  <label for="bm-fecha">Fecha de siembra</label>
                  <input id="bm-fecha" type="date" value="${esc(ind.fecha_siembra || '')}">
                </div>
                <div class="ma-field">
                  <label for="bm-hini">Altura inicial (cm)</label>
                  <input id="bm-hini" type="number" min="0" step="0.5" value="${Number(ind.altura_inicial || 0)}">
                </div>
                <div class="ma-field">
                  <label for="bm-hact">Altura actual (cm)</label>
                  <input id="bm-hact" type="number" min="0" step="0.5" value="${Number(ind.altura_actual || 0)}">
                </div>
              </div>
              ${renderCoordenadasBlocks('bm', ind)}
              <div class="ma-form-grid">
                <div class="ma-field">
                  <label for="bm-estado">Estado fitosanitario actual</label>
                  <select id="bm-estado">
                    ${ESTADOS.map((s) => `<option value="${s.code}" ${s.code === ind.estado_fitosanitario ? 'selected' : ''}>${esc(s.label)}</option>`).join('')}
                  </select>
                </div>
                <div class="ma-field">
                  <label for="bm-obs">Observaciones generales</label>
                  <input id="bm-obs" type="text" value="${esc(ind.observaciones || '')}" placeholder="Notas de ubicación o condición general">
                </div>
              </div>
              <div style="display:flex; flex-wrap:wrap; justify-content:space-between; align-items:center; gap:0.5rem; padding-top:0.25rem;">
                <button type="button" id="bm-btn-delete" class="ma-btn-danger-ghost">
                  ${icon('trash', 14)} Eliminar individuo
                </button>
                <button type="submit" id="bm-btn-save" class="ma-btn-secondary">Guardar datos maestros</button>
              </div>
            </form>
          </div>
        </section>

        <!-- SECCIÓN 2: BITÁCORA CRONOLÓGICA DE SEGUIMIENTO Y MANTENIMIENTO -->
        <section class="comp-section-card">
          <div class="comp-section-head">
            <h4>2. Bitácora cronológica de seguimiento (${entries.length})</h4>
            <button type="button" id="bit-btn-toggle-new" class="ma-btn-primary" style="min-height:2.25rem;">
              ${icon('plus', 15)} ${showNewEntryForm ? 'Ocultar formulario' : 'Nuevo Registro en Bitácora'}
            </button>
          </div>
          <div class="comp-section-body" style="display:flex; flex-direction:column; gap:1rem;">

            ${showNewEntryForm ? `
              <form id="bit-form-new-entry" class="comp-bitacora-form" style="display:flex; flex-direction:column; gap:0.875rem; padding:1rem; border:1px solid var(--primary); border-radius:var(--radius); background:var(--background);">
                <div style="display:flex; justify-content:space-between; align-items:center;">
                  <strong style="font-size:0.875rem; color:var(--primary);">Nuevo registro de mantenimiento en campo</strong>
                  <span class="ma-hint">Actualiza estado y altura automáticamente</span>
                </div>

                <div class="ma-form-grid">
                  <div class="ma-field">
                    <label for="be-fecha">Fecha de la actividad *</label>
                    <input id="be-fecha" type="date" required value="${todayISO()}">
                  </div>
                  <div class="ma-field">
                    <label for="be-resp">Responsable (encargado / operario) *</label>
                    <input id="be-resp" type="text" required value="${esc(defaultResponsable)}" placeholder="Nombre completo">
                  </div>
                </div>

                <div class="ma-form-grid">
                  <div class="ma-field">
                    <label for="be-estado">Estado fitosanitario evaluado *</label>
                    <select id="be-estado" required>
                      ${ESTADOS.map((s) => `<option value="${s.code}" ${s.code === ind.estado_fitosanitario ? 'selected' : ''}>${esc(s.label)}</option>`).join('')}
                    </select>
                  </div>
                  <div class="ma-field">
                    <label for="be-altura">Medición de altura (cm, opcional)</label>
                    <input id="be-altura" type="number" min="0" step="0.5" placeholder="Actual: ${fmtNum(ind.altura_actual, 1)} cm">
                  </div>
                </div>

                <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(15rem, 1fr)); gap:0.625rem;">
                  <div class="comp-check-card" id="card-fert">
                    <label class="comp-check-toggle">
                      <input type="checkbox" id="be-fert">
                      <span>Fertilización aplicada</span>
                    </label>
                    <div class="comp-check-details" id="det-fert" style="display:none;">
                      <input type="text" id="be-fert-det" placeholder="Ej. Humus de lombriz 500 g + cascarilla de arroz" style="min-height:2.5rem; padding:0.5rem 0.625rem; border:1px solid var(--input); border-radius:var(--radius); background:var(--card); font-size:0.875rem;">
                    </div>
                  </div>

                  <div class="comp-check-card" id="card-maleza">
                    <label class="comp-check-toggle">
                      <input type="checkbox" id="be-maleza">
                      <span>Control de maleza</span>
                    </label>
                    <div class="comp-check-details" id="det-maleza" style="display:none;">
                      <select id="be-maleza-tipo" style="min-height:2.5rem; padding:0.5rem 0.625rem; border:1px solid var(--input); border-radius:var(--radius); background:var(--card); font-size:0.875rem;">
                        ${MALEZA_TIPOS.map((t) => `<option value="${esc(t)}">${esc(t)}</option>`).join('')}
                      </select>
                      <input type="text" id="be-maleza-det" placeholder="Observaciones del plateo / desyerbe" style="min-height:2.5rem; padding:0.5rem 0.625rem; border:1px solid var(--input); border-radius:var(--radius); background:var(--card); font-size:0.875rem;">
                    </div>
                  </div>

                  <div class="comp-check-card" id="card-podas">
                    <label class="comp-check-toggle">
                      <input type="checkbox" id="be-podas">
                      <span>Podas</span>
                    </label>
                    <div class="comp-check-details" id="det-podas" style="display:none;">
                      <select id="be-podas-tipo" style="min-height:2.5rem; padding:0.5rem 0.625rem; border:1px solid var(--input); border-radius:var(--radius); background:var(--card); font-size:0.875rem;">
                        ${PODAS_TIPOS.map((t) => `<option value="${esc(t)}">${esc(t)}</option>`).join('')}
                      </select>
                      <input type="text" id="be-podas-det" placeholder="Observaciones de poda y cicatrizante" style="min-height:2.5rem; padding:0.5rem 0.625rem; border:1px solid var(--input); border-radius:var(--radius); background:var(--card); font-size:0.875rem;">
                    </div>
                  </div>

                  <div class="comp-check-card" id="card-riegos">
                    <label class="comp-check-toggle">
                      <input type="checkbox" id="be-riegos">
                      <span>Riegos</span>
                    </label>
                    <div class="comp-check-details" id="det-riegos" style="display:none;">
                      <input type="text" id="be-riegos-det" placeholder="Fuente: reservorio, cantidad / frecuencia" style="min-height:2.5rem; padding:0.5rem 0.625rem; border:1px solid var(--input); border-radius:var(--radius); background:var(--card); font-size:0.875rem;">
                    </div>
                  </div>
                </div>

                <div class="comp-check-card" id="card-rep">
                  <label class="comp-check-toggle">
                    <input type="checkbox" id="be-rep">
                    <span>Reposición (el individuo murió y se repuso en esta fecha)</span>
                  </label>
                </div>

                <div class="ma-field">
                  <label for="be-obs">Observaciones fitosanitarias / de plagas o enfermedades</label>
                  <textarea id="be-obs" rows="2" placeholder="Describe vigor foliar, plagas detectadas, estado del tutor o acciones correctivas"></textarea>
                </div>

                <div class="ma-field">
                  <label>Registros fotográficos (evidencia ante la CAR)</label>
                  <label class="ma-dropzone" style="display:flex; flex-direction:column; align-items:center; gap:0.375rem; background:var(--card);">
                    <span style="color:var(--primary);">${icon('camera', 22)}</span>
                    <span style="font-size:0.875rem; font-weight:600; color:var(--foreground);">Tomar foto o adjuntar imágenes</span>
                    <span class="ma-hint">Puedes cargar una o varias fotografías · Se registra la fecha automáticamente</span>
                    <input id="be-fotos-input" type="file" accept="image/*" capture="environment" multiple class="hidden">
                  </label>
                  <div id="be-fotos-preview" class="comp-photo-grid" style="margin-top:0.5rem;"></div>
                </div>

                <div style="display:flex; justify-content:flex-end; gap:0.5rem;">
                  <button type="button" id="be-btn-cancel" class="ma-btn-secondary">Cancelar</button>
                  <button type="submit" id="be-btn-save" class="ma-btn-primary">Guardar en bitácora</button>
                </div>
              </form>
            ` : ''}

            ${entries.length === 0 ? `
              <div class="ma-empty" style="padding:1.5rem 1rem;">
                <span style="color:var(--muted-foreground);">${icon('book', 26)}</span>
                <p style="margin:0; font-size:0.875rem;">Aún no hay visitas registradas en la bitácora de <strong>${esc(ind.codificacion)}</strong>.</p>
                <span class="ma-hint">Usa "+ Nuevo Registro en Bitácora" para documentar fertilización, plateo, podas, riegos y evidencia fotográfica.</span>
              </div>
            ` : `
              <div class="comp-timeline">
                ${entries.map((entry, eIdx) => {
                  const fotos = Array.isArray(entry.fotos_urls) ? entry.fotos_urls : [];
                  const labors = [];
                  if (entry.fertilizacion_aplicada) labors.push({ label: 'Fertilización', detail: entry.fertilizacion_detalle });
                  if (entry.control_maleza) labors.push({ label: `Maleza (${entry.control_maleza_tipo || 'Plateo'})`, detail: entry.control_maleza_detalle });
                  if (entry.podas) labors.push({ label: `Podas (${entry.podas_tipo || 'Mantenimiento'})`, detail: entry.podas_detalle });
                  if (entry.riegos) labors.push({ label: 'Riegos', detail: entry.riegos_detalle });

                  return `
                    <article class="comp-entry">
                      <div class="comp-entry-head">
                        <div style="display:flex; flex-wrap:wrap; align-items:center; gap:0.5rem;">
                          <strong class="tabular-nums" style="font-size:0.875rem; color:var(--foreground);">${esc(entry.fecha_actividad)}</strong>
                          <span class="ma-hint">· ${esc(entry.responsable)}</span>
                          ${estadoBadgeHtml(entry.estado_fitosanitario, true)}
                          ${entry.altura_registrada != null ? `<span class="ma-badge neutral tabular-nums">Altura: ${fmtNum(entry.altura_registrada, 1)} cm</span>` : ''}
                          ${entry.es_reposicion ? `<span class="ma-badge info">Reposición</span>` : ''}
                        </div>
                        <button type="button" class="ma-btn-danger-ghost" data-del-entry="${esc(entry.id)}" title="Eliminar entrada de bitácora">
                          ${icon('trash', 14)}
                        </button>
                      </div>

                      ${labors.length > 0 ? `
                        <div class="comp-labor-list">
                          ${labors.map((lb) => `<span class="comp-labor-tag"><strong>${esc(lb.label)}</strong>${lb.detail ? `: ${esc(lb.detail)}` : ''}</span>`).join('')}
                        </div>
                      ` : ''}

                      ${entry.observaciones ? `<p style="margin:0; font-size:0.8125rem; color:var(--foreground); line-height:1.45;">${esc(entry.observaciones)}</p>` : ''}

                      ${fotos.length > 0 ? `
                        <div class="comp-photo-grid">
                          ${fotos.map((f, fIdx) => {
                            const key = typeof f === 'string' ? f : f.url;
                            const fFecha = (typeof f === 'object' && f.fecha) ? f.fecha : entry.fecha_actividad;
                            const src = buildFileUrl(tenant.id, key);
                            return `
                              <button type="button" class="comp-photo-thumb" data-lb-entry="${eIdx}" data-lb-photo="${fIdx}" title="Ampliar evidencia fotográfica">
                                <img src="${esc(src)}" alt="Evidencia ${esc(ind.codificacion)} ${esc(fFecha)}" loading="lazy">
                                <span class="comp-photo-date">${esc(fFecha)}</span>
                              </button>
                            `;
                          }).join('')}
                        </div>
                      ` : ''}
                    </article>
                  `;
                }).join('')}
              </div>
            `}
          </div>
        </section>
      `;

      // Bind main photo lightbox + uploader
      if (mainPhotoSrc) {
        bodyEl.querySelector('#bit-main-photo-box')?.addEventListener('click', () => {
          openLightbox([{
            src: mainPhotoSrc,
            fecha: ind.fecha_siembra,
            caption: `${ind.codificacion} · ${ind.especie_comun} (${ind.especie_cientifica}) — Foto principal / de siembra`
          }], 0);
        });
      }

      bodyEl.querySelector('#bit-main-foto-input')?.addEventListener('change', async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        try {
          pendingMainPhoto = await compressImageFile(file);
          bodyEl.querySelector('#bit-main-foto-label').textContent = `Lista para guardar: ${pendingMainPhoto.name}`;
          bodyEl.querySelector('#bit-main-photo-box').innerHTML = `<img src="${pendingMainPhoto.base64}" alt="Nueva foto principal">`;
        } catch (err) {
          notify(err.message, 'error');
        }
      });

      // Species auto-fill scientific name on master form
      const bmEsp = bodyEl.querySelector('#bm-especie');
      const bmSci = bodyEl.querySelector('#bm-cientifica');
      bmEsp?.addEventListener('change', () => {
        const opt = bmEsp.selectedOptions[0];
        const sci = opt?.getAttribute('data-sci');
        if (sci) bmSci.value = sci;
      });

      bindCoordenadasGps(bodyEl, 'bm');

      // Save master data
      bodyEl.querySelector('#bit-form-master')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const btn = bodyEl.querySelector('#bm-btn-save');
        btn.disabled = true;
        btn.textContent = 'Guardando...';
        try {
          await apiFetch(tenant.id, `/compensacion/individuos/${encodeURIComponent(indId)}`, {
            method: 'PUT',
            body: {
              codificacion: bodyEl.querySelector('#bm-codigo').value.trim().toUpperCase(),
              especie_comun: bmEsp.value,
              especie_cientifica: bmSci.value.trim(),
              fecha_siembra: bodyEl.querySelector('#bm-fecha').value,
              altura_inicial: parseFloat(bodyEl.querySelector('#bm-hini').value || '0') || 0,
              altura_actual: parseFloat(bodyEl.querySelector('#bm-hact').value || '0') || 0,
              estado_fitosanitario: bodyEl.querySelector('#bm-estado').value,
              ...readCoordenadasValues(bodyEl, 'bm'),
              observaciones: bodyEl.querySelector('#bm-obs').value.trim(),
              foto_principal_base64: pendingMainPhoto?.base64 || null,
              foto_principal_name: pendingMainPhoto?.name || null
            }
          });
          pendingMainPhoto = null;
          notify('Datos maestros del individuo actualizados.');
          onChanged();
          await loadAndRender();
        } catch (err) {
          notify(err.message, 'error');
          btn.disabled = false;
          btn.textContent = 'Guardar datos maestros';
        }
      });

      // Delete individual
      bodyEl.querySelector('#bm-btn-delete')?.addEventListener('click', async () => {
        if (!window.confirm(`¿Eliminar el individuo ${ind.codificacion} y toda su bitácora histórica? Esta acción no se puede deshacer.`)) return;
        try {
          await apiFetch(tenant.id, `/compensacion/individuos/${encodeURIComponent(indId)}`, { method: 'DELETE' });
          notify(`Individuo ${ind.codificacion} eliminado.`);
          close();
          onChanged();
        } catch (err) {
          notify(err.message, 'error');
        }
      });

      // Toggle new bitácora entry form
      bodyEl.querySelector('#bit-btn-toggle-new')?.addEventListener('click', () => {
        showNewEntryForm = !showNewEntryForm;
        pendingEntryPhotos = [];
        loadAndRender();
      });

      // Bind new entry form controls
      if (showNewEntryForm) {
        const bindCheckCard = (chkId, cardId, detId) => {
          const chk = bodyEl.querySelector(`#${chkId}`);
          const card = bodyEl.querySelector(`#${cardId}`);
          const det = detId ? bodyEl.querySelector(`#${detId}`) : null;
          chk?.addEventListener('change', () => {
            card?.classList.toggle('is-checked', chk.checked);
            if (det) det.style.display = chk.checked ? 'flex' : 'none';
          });
        };
        bindCheckCard('be-fert', 'card-fert', 'det-fert');
        bindCheckCard('be-maleza', 'card-maleza', 'det-maleza');
        bindCheckCard('be-podas', 'card-podas', 'det-podas');
        bindCheckCard('be-riegos', 'card-riegos', 'det-riegos');
        bindCheckCard('be-rep', 'card-rep', null);

        bodyEl.querySelector('#be-rep')?.addEventListener('change', (e) => {
          if (e.target.checked) {
            bodyEl.querySelector('#be-estado').value = 'REPUESTO';
          }
        });

        const renderPendingPhotos = () => {
          const grid = bodyEl.querySelector('#be-fotos-preview');
          if (!grid) return;
          grid.innerHTML = pendingEntryPhotos.map((p, i) => `
            <div style="position:relative; border:1px solid var(--border); border-radius:0.375rem; overflow:hidden; aspect-ratio:4/3;">
              <img src="${p.base64}" alt="${esc(p.name)}" style="width:100%; height:100%; object-fit:cover;">
              <button type="button" data-rm-pending="${i}" aria-label="Quitar foto" style="position:absolute; top:4px; right:4px; width:22px; height:22px; border-radius:9999px; border:0; background:rgba(16,24,28,0.75); color:#ffffff; cursor:pointer; display:flex; align-items:center; justify-content:center;">${icon('close', 12)}</button>
            </div>
          `).join('');
          grid.querySelectorAll('[data-rm-pending]').forEach((b) => {
            b.addEventListener('click', () => {
              pendingEntryPhotos.splice(parseInt(b.getAttribute('data-rm-pending'), 10), 1);
              renderPendingPhotos();
            });
          });
        };

        bodyEl.querySelector('#be-fotos-input')?.addEventListener('change', async (e) => {
          const files = Array.from(e.target.files || []);
          for (const file of files) {
            try {
              const compressed = await compressImageFile(file);
              pendingEntryPhotos.push(compressed);
            } catch (err) {
              notify(err.message, 'error');
            }
          }
          renderPendingPhotos();
        });

        bodyEl.querySelector('#be-btn-cancel')?.addEventListener('click', () => {
          showNewEntryForm = false;
          pendingEntryPhotos = [];
          loadAndRender();
        });

        bodyEl.querySelector('#bit-form-new-entry')?.addEventListener('submit', async (e) => {
          e.preventDefault();
          const btn = bodyEl.querySelector('#be-btn-save');
          btn.disabled = true;
          btn.textContent = 'Guardando...';
          try {
            const altRaw = bodyEl.querySelector('#be-altura').value.trim();
            await apiFetch(tenant.id, `/compensacion/individuos/${encodeURIComponent(indId)}/bitacora`, {
              method: 'POST',
              body: {
                fecha_actividad: bodyEl.querySelector('#be-fecha').value,
                responsable: bodyEl.querySelector('#be-resp').value.trim(),
                estado_fitosanitario: bodyEl.querySelector('#be-estado').value,
                fertilizacion_aplicada: bodyEl.querySelector('#be-fert').checked,
                fertilizacion_detalle: bodyEl.querySelector('#be-fert-det')?.value.trim() || '',
                control_maleza: bodyEl.querySelector('#be-maleza').checked,
                control_maleza_tipo: bodyEl.querySelector('#be-maleza').checked ? (bodyEl.querySelector('#be-maleza-tipo')?.value || '') : '',
                control_maleza_detalle: bodyEl.querySelector('#be-maleza-det')?.value.trim() || '',
                podas: bodyEl.querySelector('#be-podas').checked,
                podas_tipo: bodyEl.querySelector('#be-podas').checked ? (bodyEl.querySelector('#be-podas-tipo')?.value || '') : '',
                podas_detalle: bodyEl.querySelector('#be-podas-det')?.value.trim() || '',
                riegos: bodyEl.querySelector('#be-riegos').checked,
                riegos_detalle: bodyEl.querySelector('#be-riegos-det')?.value.trim() || '',
                altura_registrada: altRaw === '' ? null : parseFloat(altRaw),
                es_reposicion: bodyEl.querySelector('#be-rep').checked,
                observaciones: bodyEl.querySelector('#be-obs').value.trim(),
                fotos_base64: pendingEntryPhotos
              }
            });
            notify('Registro guardado en la bitácora del individuo.');
            showNewEntryForm = false;
            pendingEntryPhotos = [];
            onChanged();
            await loadAndRender();
          } catch (err) {
            notify(err.message, 'error');
            btn.disabled = false;
            btn.textContent = 'Guardar en bitácora';
          }
        });
      }

      // Bind entry photo lightbox
      bodyEl.querySelectorAll('[data-lb-entry]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const eIdx = parseInt(btn.getAttribute('data-lb-entry'), 10);
          const fIdx = parseInt(btn.getAttribute('data-lb-photo'), 10);
          const entry = entries[eIdx];
          if (!entry) return;
          const slides = (entry.fotos_urls || []).map((f) => {
            const key = typeof f === 'string' ? f : f.url;
            const fecha = (typeof f === 'object' && f.fecha) ? f.fecha : entry.fecha_actividad;
            return {
              src: buildFileUrl(tenant.id, key),
              fecha,
              caption: `${ind.codificacion} (${ind.especie_comun}) · ${entry.responsable} · ${getEstadoMeta(entry.estado_fitosanitario).label}${entry.observaciones ? ` — ${entry.observaciones}` : ''}`
            };
          });
          openLightbox(slides, fIdx);
        });
      });

      // Bind delete entry
      bodyEl.querySelectorAll('[data-del-entry]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const eid = btn.getAttribute('data-del-entry');
          if (!window.confirm('¿Eliminar este registro de la bitácora?')) return;
          try {
            await apiFetch(tenant.id, `/compensacion/individuos/${encodeURIComponent(indId)}/bitacora/${encodeURIComponent(eid)}`, { method: 'DELETE' });
            notify('Registro eliminado de la bitácora.');
            onChanged();
            await loadAndRender();
          } catch (err) {
            notify(err.message, 'error');
          }
        });
      });
    } catch (err) {
      bodyEl.innerHTML = `<div class="ma-empty">${esc(err.message)}</div>`;
    }
  }

  await loadAndRender();
}

// =============================================================================
// REPORTE PDF (FORMATO CAR — INFORME TÉCNICO SEMESTRAL)
// =============================================================================
async function fetchImageAsDataUrl(url) {
  try {
    const resp = await fetch(url, { headers: getHeaders() });
    if (!resp.ok) return '';
    const blob = await resp.blob();
    return await new Promise((resolve) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result || ''));
      r.onerror = () => resolve('');
      r.readAsDataURL(blob);
    });
  } catch {
    return '';
  }
}

async function generateCarPdfReport(tenant, btnEl) {
  const prevLabel = btnEl ? btnEl.innerHTML : '';
  if (btnEl) {
    btnEl.disabled = true;
    btnEl.textContent = 'Generando PDF CAR...';
  }
  try {
    const data = await apiFetch(tenant.id, '/compensacion?include_bitacora=true');
    const k = data.kpis;
    const pinfo = data.plan_info;
    const bitMap = data.bitacora_por_individuo || {};
    const fechaGen = todayISO();

    // Precargar hasta 60 fotos de evidencia como DataURL para renderizado fiable en html2pdf
    const photoCache = new Map();
    const photoKeys = [];
    for (const ind of data.individuos) {
      if (ind.foto_principal_url && photoKeys.length < 60) photoKeys.push(ind.foto_principal_url);
      const entries = bitMap[ind.id] || [];
      for (const e of entries.slice(0, 2)) {
        for (const f of (e.fotos_urls || []).slice(0, 2)) {
          const key = typeof f === 'string' ? f : f.url;
          if (key && photoKeys.length < 60) photoKeys.push(key);
        }
      }
    }
    const uniqueKeys = Array.from(new Set(photoKeys));
    await Promise.all(uniqueKeys.map(async (key) => {
      const durl = await fetchImageAsDataUrl(buildFileUrl(tenant.id, key));
      if (durl) photoCache.set(key, durl);
    }));

    const supText = k.supervivencia_pct == null ? 'Sin registros' : `${fmtNum(k.supervivencia_pct, 1)}%`;
    const supBadge = k.cumple_car_90 === true
      ? 'CUMPLE MÍNIMO CAR (≥ 90%)'
      : (k.cumple_car_90 === false ? 'REQUIERE REPOSICIÓN (< 90% CAR)' : 'PENDIENTE DE REGISTRO');

    const reportEl = document.createElement('div');
    reportEl.style.cssText = 'font-family: system-ui, -apple-system, Helvetica, Arial, sans-serif; color:#172125; background:#ffffff; padding:20px; width:760px;';
    reportEl.innerHTML = `
      <div style="border-bottom:2px solid #0f766e; padding-bottom:12px; margin-bottom:16px; display:flex; justify-content:space-between; align-items:flex-start;">
        <div>
          <div style="font-size:11px; text-transform:uppercase; letter-spacing:0.06em; color:#0f766e; font-weight:700;">Informe Técnico Semestral · Formato CAR</div>
          <h1 style="margin:4px 0 2px; font-size:18px; font-weight:700; color:#172125;">${esc(pinfo.documento)}</h1>
          <div style="font-size:11px; color:#526066;">${esc(data.company_name)} · NIT ${esc(data.company_nit || 'N/A')}</div>
          <div style="font-size:11px; color:#526066;">${esc(pinfo.acto_administrativo)} · ${esc(pinfo.predio)} (${fmtInt(pinfo.area_m2)} m²) · Vigencia ${esc(pinfo.vigencia)}</div>
        </div>
        <div style="text-align:right; font-size:11px; color:#526066;">
          <div><strong>Fecha emisión:</strong> ${esc(fechaGen)}</div>
          <div style="margin-top:4px; padding:3px 8px; border-radius:4px; border:1px solid ${k.cumple_car_90 === false ? '#fecdd3' : '#a7f3d0'}; background:${k.cumple_car_90 === false ? '#fff1f2' : '#ecfdf5'}; color:${k.cumple_car_90 === false ? '#be123c' : '#047857'}; font-weight:700;">
            ${esc(supBadge)}
          </div>
        </div>
      </div>

      <h2 style="font-size:13px; font-weight:700; color:#0f766e; margin:0 0 8px;">1. Resumen Ejecutivo de Indicadores</h2>
      <table style="width:100%; border-collapse:collapse; font-size:11px; margin-bottom:16px;">
        <tr>
          <td style="border:1px solid #d9dfe2; padding:8px; width:25%;">
            <div style="color:#526066;">Sembrados vs. Meta</div>
            <div style="font-size:16px; font-weight:700; margin-top:2px;">${fmtInt(k.total_sembrados)} / ${fmtInt(k.meta_total)}</div>
            <div style="color:#526066;">Avance: ${fmtNum(k.avance_siembra_pct, 1)}%</div>
          </td>
          <td style="border:1px solid #d9dfe2; padding:8px; width:25%;">
            <div style="color:#526066;">Supervivencia (Meta CAR ≥ 90%)</div>
            <div style="font-size:16px; font-weight:700; margin-top:2px; color:${k.cumple_car_90 === false ? '#be123c' : '#047857'};">${esc(supText)}</div>
            <div style="color:#526066;">Vivos: ${fmtInt(k.vivos)} árboles</div>
          </td>
          <td style="border:1px solid #d9dfe2; padding:8px; width:25%;">
            <div style="color:#526066;">En Alerta / Enfermos</div>
            <div style="font-size:16px; font-weight:700; margin-top:2px; color:${k.alerta_enfermos > 0 ? '#b45309' : '#172125'};">${fmtInt(k.alerta_enfermos)}</div>
            <div style="color:#526066;">Obs.: ${fmtInt(k.en_observacion)} · Plaga: ${fmtInt(k.con_plaga)}</div>
          </td>
          <td style="border:1px solid #d9dfe2; padding:8px; width:25%;">
            <div style="color:#526066;">Mortalidad y Reposiciones</div>
            <div style="font-size:16px; font-weight:700; margin-top:2px;">${fmtInt(k.muertos)} / ${fmtInt(k.repuestos)}</div>
            <div style="color:#526066;">Muertos sin reponer / Repuestos</div>
          </td>
        </tr>
      </table>

      <h2 style="font-size:13px; font-weight:700; color:#0f766e; margin:0 0 8px;">2. Cumplimiento por Especie Nativa</h2>
      <table style="width:100%; border-collapse:collapse; font-size:10.5px; margin-bottom:18px;">
        <thead>
          <tr style="background:#0f766e; color:#ffffff;">
            <th style="padding:6px; text-align:left; border:1px solid #0f766e;">Especie Común</th>
            <th style="padding:6px; text-align:left; border:1px solid #0f766e;">Nombre Científico</th>
            <th style="padding:6px; text-align:right; border:1px solid #0f766e;">Meta</th>
            <th style="padding:6px; text-align:right; border:1px solid #0f766e;">Sembrados</th>
            <th style="padding:6px; text-align:right; border:1px solid #0f766e;">Vivos</th>
            <th style="padding:6px; text-align:right; border:1px solid #0f766e;">Muertos</th>
            <th style="padding:6px; text-align:right; border:1px solid #0f766e;">Repuestos</th>
            <th style="padding:6px; text-align:right; border:1px solid #0f766e;">% Meta</th>
          </tr>
        </thead>
        <tbody>
          ${data.especies.map((e) => `
            <tr>
              <td style="padding:5px 6px; border:1px solid #d9dfe2; font-weight:600;">${esc(e.especie_comun)}</td>
              <td style="padding:5px 6px; border:1px solid #d9dfe2; font-style:italic; color:#526066;">${esc(e.especie_cientifica)}</td>
              <td style="padding:5px 6px; border:1px solid #d9dfe2; text-align:right;">${fmtInt(e.meta_individuos)}</td>
              <td style="padding:5px 6px; border:1px solid #d9dfe2; text-align:right;">${fmtInt(e.sembrados)}</td>
              <td style="padding:5px 6px; border:1px solid #d9dfe2; text-align:right;">${fmtInt(e.vivos)}</td>
              <td style="padding:5px 6px; border:1px solid #d9dfe2; text-align:right;">${fmtInt(e.muertos)}</td>
              <td style="padding:5px 6px; border:1px solid #d9dfe2; text-align:right;">${fmtInt(e.repuestos)}</td>
              <td style="padding:5px 6px; border:1px solid #d9dfe2; text-align:right; font-weight:600;">${fmtNum(e.cumplimiento_pct, 1)}%</td>
            </tr>
          `).join('')}
          <tr style="background:#e4f3f1; font-weight:700; color:#0f766e;">
            <td colspan="2" style="padding:6px; border:1px solid #0f766e;">TOTAL PLAN DE COMPENSACIÓN</td>
            <td style="padding:6px; border:1px solid #0f766e; text-align:right;">${fmtInt(k.meta_total)}</td>
            <td style="padding:6px; border:1px solid #0f766e; text-align:right;">${fmtInt(k.total_sembrados)}</td>
            <td style="padding:6px; border:1px solid #0f766e; text-align:right;">${fmtInt(k.vivos)}</td>
            <td style="padding:6px; border:1px solid #0f766e; text-align:right;">${fmtInt(k.muertos)}</td>
            <td style="padding:6px; border:1px solid #0f766e; text-align:right;">${fmtInt(k.repuestos)}</td>
            <td style="padding:6px; border:1px solid #0f766e; text-align:right;">${fmtNum(k.avance_siembra_pct, 1)}%</td>
          </tr>
        </tbody>
      </table>

      <h2 style="font-size:13px; font-weight:700; color:#0f766e; margin:0 0 8px;">3. Fichas Individuales y Registro Fotográfico (${fmtInt(data.individuos.length)} individuos)</h2>
      ${data.individuos.length === 0 ? `<p style="font-size:11px; color:#526066;">No existen individuos sembrados registrados a la fecha de generación del informe.</p>` : data.individuos.map((ind) => {
        const entries = bitMap[ind.id] || [];
        const latest = entries[0];
        const thumbs = [];
        if (ind.foto_principal_url && photoCache.has(ind.foto_principal_url)) {
          thumbs.push({ src: photoCache.get(ind.foto_principal_url), label: `Siembra (${ind.fecha_siembra})` });
        }
        entries.slice(0, 2).forEach((e) => {
          (e.fotos_urls || []).slice(0, 2).forEach((f) => {
            const key = typeof f === 'string' ? f : f.url;
            const fecha = (typeof f === 'object' && f.fecha) ? f.fecha : e.fecha_actividad;
            if (key && photoCache.has(key)) thumbs.push({ src: photoCache.get(key), label: `Visita ${fecha}` });
          });
        });

        return `
          <div style="border:1px solid #d9dfe2; border-radius:6px; padding:10px; margin-bottom:10px; page-break-inside:avoid;">
            <div style="display:flex; justify-content:space-between; align-items:center; border-bottom:1px solid #e9edef; padding-bottom:5px; margin-bottom:6px;">
              <div>
                <strong style="font-size:12px;">${esc(ind.codificacion)}</strong> · <strong>${esc(ind.especie_comun)}</strong>
                <span style="font-style:italic; color:#526066; font-size:10.5px;">(${esc(ind.especie_cientifica)})</span>
              </div>
              <span style="font-size:10px; font-weight:700; padding:2px 7px; border-radius:999px; border:1px solid #d9dfe2;">
                ${esc(getEstadoMeta(ind.estado_fitosanitario).label)}
              </span>
            </div>
            <div style="font-size:10.5px; color:#526066; margin-bottom:6px;">
              Siembra: <strong style="color:#172125;">${esc(ind.fecha_siembra)}</strong> ·
              Altura inicial: <strong style="color:#172125;">${fmtNum(ind.altura_inicial, 1)} cm</strong> ·
              Altura actual: <strong style="color:#172125;">${fmtNum(ind.altura_actual, 1)} cm</strong> ·
              Visitas en bitácora: <strong style="color:#172125;">${entries.length}</strong>
            </div>
            ${latest ? `
              <div style="font-size:10.5px; background:#f3f5f6; padding:6px 8px; border-radius:4px; margin-bottom:${thumbs.length ? '6px' : '0'};">
                <strong>Último seguimiento (${esc(latest.fecha_actividad)} · ${esc(latest.responsable)}):</strong>
                ${[
                  latest.fertilizacion_aplicada ? `Fertilización${latest.fertilizacion_detalle ? ` (${latest.fertilizacion_detalle})` : ''}` : null,
                  latest.control_maleza ? `Control maleza ${latest.control_maleza_tipo || ''}${latest.control_maleza_detalle ? ` (${latest.control_maleza_detalle})` : ''}` : null,
                  latest.podas ? `Poda ${latest.podas_tipo || ''}${latest.podas_detalle ? ` (${latest.podas_detalle})` : ''}` : null,
                  latest.riegos ? `Riego${latest.riegos_detalle ? ` (${latest.riegos_detalle})` : ''}` : null,
                  latest.es_reposicion ? 'Reposición ejecutada' : null
                ].filter(Boolean).join(' · ') || 'Inspección fitosanitaria'}
                ${latest.observaciones ? ` — ${esc(latest.observaciones)}` : ''}
              </div>
            ` : ''}
            ${thumbs.length > 0 ? `
              <div style="display:flex; gap:8px; flex-wrap:wrap;">
                ${thumbs.slice(0, 4).map((t) => `
                  <div style="width:120px; border:1px solid #d9dfe2; border-radius:4px; overflow:hidden;">
                    <img src="${t.src}" style="width:120px; height:84px; object-fit:cover; display:block;">
                    <div style="font-size:9px; text-align:center; padding:2px; background:#f3f5f6; color:#526066;">${esc(t.label)}</div>
                  </div>
                `).join('')}
              </div>
            ` : ''}
          </div>
        `;
      }).join('')}
    `;

    const empSlug = String(data.company_name || tenant.id).replace(/[^a-zA-Z0-9_-]+/g, '_');
    const filename = `Informe_CAR_Compensacion_${empSlug}_${fechaGen}.pdf`;

    if (typeof window.html2pdf === 'function') {
      await window.html2pdf()
        .set({
          margin: [10, 10, 10, 10],
          filename,
          image: { type: 'jpeg', quality: 0.92 },
          html2canvas: { scale: 2, useCORS: true, logging: false },
          jsPDF: { unit: 'mm', format: 'letter', orientation: 'portrait' }
        })
        .from(reportEl)
        .save();
      notify(`Reporte PDF CAR descargado (${filename}).`);
    } else {
      const win = window.open('', '_blank', 'width=900,height=900');
      if (win) {
        win.document.write(`<!DOCTYPE html><html lang="es"><head><title>${esc(filename)}</title></head><body>${reportEl.outerHTML}<script>window.onload=()=>window.print();<\/script></body></html>`);
        win.document.close();
      } else {
        notify('Permite ventanas emergentes para imprimir el Reporte PDF CAR.', 'warning');
      }
    }
  } catch (err) {
    notify(`No se pudo generar el Reporte PDF CAR: ${err.message}`, 'error');
  } finally {
    if (btnEl) {
      btnEl.disabled = false;
      btnEl.innerHTML = prevLabel;
    }
  }
}

// =============================================================================
// VISTA PRINCIPAL: OPCIÓN 5 — COMPENSACIÓN
// =============================================================================
export async function renderMineroCompensacion(container) {
  const tenant = resolveTenant(container, renderMineroCompensacion);
  if (!tenant) return;

  const renderSeq = (container._mcRenderSeq = (container._mcRenderSeq || 0) + 1);
  if (!container.querySelector('.ma-root, .mc-root, .ma-topbar')) {
    container.innerHTML = `<div class="ma-panel"><div class="ma-empty">Cargando módulo de Compensación Ambiental...</div></div>`;
  }

  try {
    const data = await apiFetch(tenant.id, '/compensacion');
    if (container._mcRenderSeq !== renderSeq) return;
    lastDashboardData = data;
    renderDashboardView(container, tenant, data);
  } catch (err) {
    container.innerHTML = `<div class="ma-panel"><div class="ma-empty">Error cargando Compensación: ${esc(err.message)}</div></div>`;
  }
}

function applyFilters(individuos) {
  const q = filters.search.trim().toLowerCase();
  return individuos.filter((ind) => {
    if (filters.especie !== 'ALL' && String(ind.especie_comun || '').toLowerCase() !== filters.especie.toLowerCase()) {
      return false;
    }
    if (filters.estado !== 'ALL' && ind.estado_fitosanitario !== filters.estado) {
      return false;
    }
    if (filters.desde && String(ind.fecha_siembra || '') < filters.desde) {
      return false;
    }
    if (filters.hasta && String(ind.fecha_siembra || '') > filters.hasta) {
      return false;
    }
    if (q) {
      const hay = `${ind.codificacion || ''} ${ind.especie_comun || ''} ${ind.especie_cientifica || ''} ${ind.observaciones || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

function renderDashboardView(container, tenant, data) {
  const k = data.kpis;
  const pinfo = data.plan_info;
  const especies = data.especies || [];
  const empSlug = String(tenant.razonSocial || tenant.id).replace(/[^a-zA-Z0-9_-]+/g, '_');

  const supTone = k.supervivencia_pct == null
    ? 'neutral'
    : (k.supervivencia_pct >= 90 ? 'ok' : (k.supervivencia_pct >= 80 ? 'warn' : 'danger'));
  const supAccent = k.supervivencia_pct == null
    ? ''
    : (k.supervivencia_pct >= 90 ? 'comp-kpi-accent-ok' : (k.supervivencia_pct >= 80 ? 'comp-kpi-accent-warn' : 'comp-kpi-accent-danger'));
  const supLabel = k.supervivencia_pct == null
    ? 'Sin registros'
    : (k.supervivencia_pct >= 90 ? 'Cumple CAR' : 'Bajo mínimo CAR');

  container.innerHTML = `
    <div class="ma-root">
      <!-- ENCABEZADO EJECUTIVO -->
      <div class="ma-topbar">
        <div class="ma-title-group">
          <h1>Compensación</h1>
          <p>${esc(pinfo.documento)} · <span class="nit">${esc(tenant.razonSocial)} · NIT ${esc(tenant.nit || 'N/A')}</span></p>
          <div class="comp-plan-strip">
            <span class="comp-plan-chip">${esc(pinfo.acto_administrativo)}</span>
            <span class="comp-plan-chip">${esc(pinfo.predio)} · ${fmtInt(pinfo.area_m2)} m²</span>
            <span class="comp-plan-chip">Vigencia ${esc(pinfo.vigencia)}</span>
          </div>
        </div>
        <div class="ma-topbar-controls">
          <button type="button" id="comp-btn-excel" class="ma-btn-secondary">
            ${icon('download', 15)} Exportar Bitácora (.xlsx)
          </button>
          <button type="button" id="comp-btn-pdf" class="ma-btn-secondary">
            ${icon('fileText', 15)} Reporte PDF (Formato CAR)
          </button>
          <button type="button" id="comp-btn-bulk" class="ma-btn-secondary">
            ${icon('upload', 15)} Carga Masiva
          </button>
          <button type="button" id="comp-btn-new" class="ma-btn-primary">
            ${icon('plus', 15)} Registrar Nuevo Individuo
          </button>
        </div>
      </div>

      <!-- A.1 TARJETAS DE KPIs PRINCIPALES -->
      <div class="ma-kpi-grid">
        <div class="ma-kpi">
          <div class="ma-kpi-label">Total Individuos Sembrados vs. Meta</div>
          <div class="ma-kpi-value">${fmtInt(k.total_sembrados)} <span style="font-size:0.875rem; font-weight:500; color:var(--muted-foreground);">/ ${fmtInt(k.meta_total)} árboles</span></div>
          <div style="margin-top:0.5rem; display:flex; align-items:center; gap:0.5rem;">
            <div class="comp-bar-track"><div class="comp-bar-fill" style="width:${Math.min(100, k.avance_siembra_pct || 0)}%;"></div></div>
            <span class="ma-kpi-sub" style="margin:0; font-weight:600; color:var(--foreground);">${fmtNum(k.avance_siembra_pct, 1)}%</span>
          </div>
        </div>

        <div class="ma-kpi ${supAccent}">
          <div class="ma-kpi-label">Porcentaje de Supervivencia</div>
          <div class="ma-kpi-value" style="display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:0.375rem;">
            <span>${k.supervivencia_pct == null ? '—' : `${fmtNum(k.supervivencia_pct, 1)}%`}</span>
            <span class="ma-badge ${supTone}">${esc(supLabel)}</span>
          </div>
          <div class="ma-kpi-sub">${fmtInt(k.vivos)} vivos de ${fmtInt(k.total_sembrados)} sembrados · Mínimo CAR: 90%</div>
        </div>

        <div class="ma-kpi ${k.alerta_enfermos > 0 ? 'comp-kpi-accent-warn' : ''}">
          <div class="ma-kpi-label">Individuos en Alerta / Enfermos</div>
          <div class="ma-kpi-value">${fmtInt(k.alerta_enfermos)}</div>
          <div class="ma-kpi-sub">${fmtInt(k.en_observacion)} en observación · ${fmtInt(k.con_plaga)} con plaga/enfermedad</div>
        </div>

        <div class="ma-kpi ${k.muertos > 0 ? 'comp-kpi-accent-danger' : (k.repuestos > 0 ? 'comp-kpi-accent-info' : '')}">
          <div class="ma-kpi-label">Mortalidad y Reposiciones</div>
          <div class="ma-kpi-value">${fmtInt(k.muertos)} <span style="font-size:0.8125rem; font-weight:500; color:var(--muted-foreground);">muertos ·</span> ${fmtInt(k.repuestos)} <span style="font-size:0.8125rem; font-weight:500; color:#1d4ed8;">repuestos</span></div>
          <div class="ma-kpi-sub">${fmtInt(k.total_bitacoras)} entradas registradas en bitácora</div>
        </div>
      </div>

      <!-- A.2 RESUMEN POR ESPECIE (CATÁLOGO CAR + BARRAS DE CUMPLIMIENTO) -->
      <section class="ma-panel">
        <div class="ma-panel-head">
          <div>
            <h2>Resumen por Especie Nativa (Plan de Compensación 2026)</h2>
          </div>
          <button type="button" id="comp-btn-toggle-species" class="ma-btn-secondary" style="min-height:2rem; font-size:0.75rem;">
            ${icon('plus', 14)} Agregar especie
          </button>
        </div>

        <div id="comp-add-species-wrap" style="display:none; padding:1rem 1.25rem; border-bottom:1px solid var(--border); background:var(--background);">
          <form id="comp-form-new-species" style="display:grid; grid-template-columns:repeat(auto-fit, minmax(11rem, 1fr)); gap:0.75rem; align-items:end;">
            <div class="ma-field">
              <label for="sp-comun">Nombre común *</label>
              <input id="sp-comun" type="text" required placeholder="Ej. Arrayán">
            </div>
            <div class="ma-field">
              <label for="sp-cientifica">Nombre científico *</label>
              <input id="sp-cientifica" type="text" required placeholder="Ej. Myrcianthes leucoxyla">
            </div>
            <div class="ma-field">
              <label for="sp-prefijo">Prefijo código</label>
              <input id="sp-prefijo" type="text" maxlength="8" placeholder="Ej. ARR" style="font-family:var(--font-mono); text-transform:uppercase;">
            </div>
            <div class="ma-field">
              <label for="sp-meta">Meta individuos</label>
              <input id="sp-meta" type="number" min="0" value="20">
            </div>
            <div style="display:flex; gap:0.5rem;">
              <button type="submit" class="ma-btn-primary">Guardar especie</button>
              <button type="button" id="sp-btn-cancel" class="ma-btn-secondary">Cancelar</button>
            </div>
          </form>
        </div>

        <div class="ma-table-wrap">
          <table class="ma-table comp-species-table">
            <thead>
              <tr>
                <th>Especie Nativa</th>
                <th class="num">Meta</th>
                <th class="num">Sembr.</th>
                <th class="num">Vivos</th>
                <th class="num" title="Muertos / Repuestos">Muer. / Rep.</th>
                <th style="min-width:8rem;">Avance Meta</th>
                <th class="num">Superv.</th>
                <th style="text-align:right;">Acción</th>
              </tr>
            </thead>
            <tbody>
              ${especies.map((e) => {
                const pct = Math.min(100, Number(e.cumplimiento_pct || 0));
                const supVal = e.supervivencia_pct;
                const supClass = supVal == null ? 'neutral' : (supVal >= 90 ? 'ok' : (supVal >= 80 ? 'warn' : 'danger'));
                return `
                  <tr>
                    <td>
                      <div style="font-weight:600; color:var(--foreground);">${esc(e.especie_comun)}</div>
                      <div class="comp-sci">${esc(e.especie_cientifica)}</div>
                    </td>
                    <td class="num">${fmtInt(e.meta_individuos)}</td>
                    <td class="num"><strong>${fmtInt(e.sembrados)}</strong></td>
                    <td class="num">${fmtInt(e.vivos)}</td>
                    <td class="num">
                      <span style="color:${e.muertos > 0 ? 'var(--danger-fg)' : 'var(--muted-foreground)'};">${fmtInt(e.muertos)}</span>
                      <span style="color:var(--muted-foreground);"> / </span>
                      <span style="color:${e.repuestos > 0 ? '#1d4ed8' : 'var(--muted-foreground)'};">${fmtInt(e.repuestos)}</span>
                    </td>
                    <td>
                      <div style="display:flex; align-items:center; gap:0.5rem;">
                        <div class="comp-bar-track"><div class="comp-bar-fill" style="width:${pct}%;"></div></div>
                        <span class="tabular-nums" style="font-size:0.75rem; font-weight:600; min-width:3rem; text-align:right;">${fmtNum(e.cumplimiento_pct, 1)}%</span>
                      </div>
                    </td>
                    <td class="num">
                      <span class="ma-badge ${supClass}">${supVal == null ? '—' : `${fmtNum(supVal, 1)}%`}</span>
                    </td>
                    <td style="text-align:right;">
                      <button type="button" class="ma-btn-secondary" style="min-height:1.875rem; padding:0 0.625rem; font-size:0.75rem;" data-quick-plant="${esc(e.especie_comun)}">
                        ${icon('plus', 13)} Sembrar
                      </button>
                    </td>
                  </tr>
                `;
              }).join('')}
              <tr class="is-total">
                <td>TOTAL PLAN COMPENSACIÓN</td>
                <td class="num">${fmtInt(k.meta_total)}</td>
                <td class="num">${fmtInt(k.total_sembrados)}</td>
                <td class="num">${fmtInt(k.vivos)}</td>
                <td class="num">${fmtInt(k.muertos)} / ${fmtInt(k.repuestos)}</td>
                <td>
                  <div style="display:flex; align-items:center; gap:0.5rem;">
                    <div class="comp-bar-track"><div class="comp-bar-fill" style="width:${Math.min(100, k.avance_siembra_pct || 0)}%;"></div></div>
                    <span class="tabular-nums" style="font-size:0.75rem; min-width:3rem; text-align:right;">${fmtNum(k.avance_siembra_pct, 1)}%</span>
                  </div>
                </td>
                <td class="num">${k.supervivencia_pct == null ? '—' : `${fmtNum(k.supervivencia_pct, 1)}%`}</td>
                <td></td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <!-- B. DIRECTORIO / INVENTARIO DE INDIVIDUOS PLANTADOS -->
      <section class="ma-panel">
        <div class="ma-panel-head">
          <div style="display:flex; align-items:center; gap:0.625rem;">
            <h2>Directorio e Inventario de Individuos Plantados</h2>
            <span id="comp-inv-count" class="ma-badge neutral tabular-nums"></span>
          </div>
          <button type="button" id="comp-btn-new-2" class="ma-btn-primary" style="min-height:2rem; font-size:0.75rem;">
            ${icon('plus', 14)} Registrar Nuevo Individuo
          </button>
        </div>

        <!-- Filtros rápidos -->
        <div class="comp-filter-bar">
          <div class="ma-field">
            <label for="flt-search">Buscar por codificación o especie</label>
            <input id="flt-search" type="search" value="${esc(filters.search)}" placeholder="Ej. CHI-001, HAY-015, Aliso...">
          </div>
          <div class="ma-field">
            <label for="flt-especie">Especie</label>
            <select id="flt-especie">
              <option value="ALL">Todas las especies</option>
              ${especies.map((e) => `<option value="${esc(e.especie_comun)}" ${filters.especie === e.especie_comun ? 'selected' : ''}>${esc(e.especie_comun)}</option>`).join('')}
            </select>
          </div>
          <div class="ma-field">
            <label for="flt-estado">Estado fitosanitario</label>
            <select id="flt-estado">
              <option value="ALL">Todos los estados</option>
              ${ESTADOS.map((s) => `<option value="${s.code}" ${filters.estado === s.code ? 'selected' : ''}>${esc(s.label)}</option>`).join('')}
            </select>
          </div>
          <div class="ma-field">
            <label for="flt-desde">Siembra desde</label>
            <input id="flt-desde" type="date" value="${esc(filters.desde)}">
          </div>
          <div class="ma-field">
            <label for="flt-hasta">Siembra hasta</label>
            <input id="flt-hasta" type="date" value="${esc(filters.hasta)}">
          </div>
          <button type="button" id="flt-clear" class="ma-btn-secondary" style="height:2.5rem;">Limpiar</button>
        </div>

        <div id="comp-inventory-mount"></div>
      </section>
    </div>
  `;

  const reloadAll = () => renderMineroCompensacion(container);

  // Header actions
  container.querySelector('#comp-btn-excel')?.addEventListener('click', () => {
    downloadWithAuth(`${getApiBase(tenant.id)}/compensacion/export-excel`, `Compensacion_Ambiental_CAR_${empSlug}_${todayISO().replace(/-/g, '')}.xlsx`);
  });
  container.querySelector('#comp-btn-pdf')?.addEventListener('click', (e) => {
    generateCarPdfReport(tenant, e.currentTarget);
  });
  container.querySelector('#comp-btn-bulk')?.addEventListener('click', () => {
    openBulkImportDrawer(tenant, especies, reloadAll);
  });
  const openNew = (spName = null) => openNewIndividualDrawer(tenant, especies, spName, reloadAll);
  container.querySelector('#comp-btn-new')?.addEventListener('click', () => openNew());
  container.querySelector('#comp-btn-new-2')?.addEventListener('click', () => openNew());
  container.querySelectorAll('[data-quick-plant]').forEach((btn) => {
    btn.addEventListener('click', () => openNew(btn.getAttribute('data-quick-plant')));
  });

  // Add new custom species inline panel
  const addSpWrap = container.querySelector('#comp-add-species-wrap');
  container.querySelector('#comp-btn-toggle-species')?.addEventListener('click', () => {
    addSpWrap.style.display = addSpWrap.style.display === 'none' ? 'block' : 'none';
  });
  container.querySelector('#sp-btn-cancel')?.addEventListener('click', () => {
    addSpWrap.style.display = 'none';
  });
  container.querySelector('#comp-form-new-species')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await apiFetch(tenant.id, '/compensacion/especies', {
        method: 'POST',
        body: {
          especie_comun: container.querySelector('#sp-comun').value.trim(),
          especie_cientifica: container.querySelector('#sp-cientifica').value.trim(),
          prefijo_codigo: container.querySelector('#sp-prefijo').value.trim().toUpperCase(),
          meta_individuos: parseInt(container.querySelector('#sp-meta').value || '0', 10) || 0
        }
      });
      notify('Especie nativa agregada al plan de compensación.');
      reloadAll();
    } catch (err) {
      notify(err.message, 'error');
    }
  });

  // Render filtered inventory (Desktop table + Mobile cards)
  const invMount = container.querySelector('#comp-inventory-mount');
  const countBadge = container.querySelector('#comp-inv-count');

function openEditIndividualDrawer(tenant, ind, especies, onSaved) {
  let pendingPhoto = null;
  const currentFotoUrl = ind.foto_principal_url ? buildFileUrl(tenant.id, ind.foto_principal_url) : '';

  openDrawer({
    id: 'comp-drawer-edit-tree',
    title: `Editar individuo · ${ind.codificacion}`,
    bodyHtml: `
      <form id="comp-form-edit-tree" class="comp-bitacora-form" style="display:flex; flex-direction:column; gap:1rem;">
        <div class="ma-form-grid">
          <div class="ma-field">
            <label for="et-especie">Especie nativa *</label>
            <select id="et-especie" required>
              ${especies.map((e) => `<option value="${esc(e.especie_comun)}" data-sci="${esc(e.especie_cientifica)}" ${e.especie_comun.toLowerCase() === String(ind.especie_comun || '').toLowerCase() ? 'selected' : ''}>${esc(e.especie_comun)} (${esc(e.especie_cientifica)})</option>`).join('')}
              ${!especies.some((e) => e.especie_comun.toLowerCase() === String(ind.especie_comun || '').toLowerCase()) ? `<option value="${esc(ind.especie_comun)}" data-sci="${esc(ind.especie_cientifica)}" selected>${esc(ind.especie_comun)}</option>` : ''}
            </select>
          </div>
          <div class="ma-field">
            <label for="et-codigo">Codificación en campo *</label>
            <input id="et-codigo" type="text" required value="${esc(ind.codificacion)}" placeholder="Ej. HAY-001" style="font-family:var(--font-mono); text-transform:uppercase;">
          </div>
        </div>

        <div class="ma-form-grid">
          <div class="ma-field">
            <label for="et-cientifica">Nombre científico</label>
            <input id="et-cientifica" type="text" value="${esc(ind.especie_cientifica || '')}" style="font-style:italic;">
          </div>
          <div class="ma-field">
            <label for="et-fecha">Fecha de siembra *</label>
            <input id="et-fecha" type="date" required value="${esc(ind.fecha_siembra || todayISO())}">
          </div>
        </div>

        <div class="ma-form-grid-3">
          <div class="ma-field">
            <label for="et-hini">Altura inicial (cm)</label>
            <input id="et-hini" type="number" min="0" step="0.5" value="${Number(ind.altura_inicial || 0)}">
          </div>
          <div class="ma-field">
            <label for="et-hact">Altura actual (cm)</label>
            <input id="et-hact" type="number" min="0" step="0.5" value="${Number(ind.altura_actual || 0)}">
          </div>
          <div class="ma-field">
            <label for="et-estado">Estado fitosanitario</label>
            <select id="et-estado">
              ${ESTADOS.map((s) => `<option value="${s.code}" ${s.code === ind.estado_fitosanitario ? 'selected' : ''}>${esc(s.label)}</option>`).join('')}
            </select>
          </div>
        </div>

        ${renderCoordenadasBlocks('et', ind)}

        <div class="ma-field">
          <label for="et-obs">Observaciones / ubicación en parcela</label>
          <textarea id="et-obs" rows="2" placeholder="Ej. Polígono norte, tutor instalado, plateo inicial de 1 m">${esc(ind.observaciones || '')}</textarea>
        </div>

        <div class="ma-field">
          <label>Foto principal / de siembra (opcional)</label>
          ${currentFotoUrl ? `
            <div style="display:flex; align-items:center; gap:0.75rem; margin-bottom:0.5rem;">
              <img src="${currentFotoUrl}" alt="${esc(ind.codificacion)}" style="width:4rem; height:4rem; object-fit:cover; border-radius:var(--radius); border:1px solid var(--border);">
              <span class="ma-hint">Foto actual guardada. Sube una nueva imagen solo si deseas reemplazarla.</span>
            </div>
          ` : ''}
          <label class="ma-dropzone" style="display:flex; flex-direction:column; align-items:center; gap:0.375rem;">
            <span style="color:var(--primary);">${icon('camera', 22)}</span>
            <span style="font-size:0.8125rem; font-weight:600; color:var(--foreground);">Cambiar o subir foto con cámara</span>
            <span class="ma-hint" id="et-photo-status">JPG, PNG o WebP · Se optimiza automáticamente para evidencia CAR</span>
            <input id="et-foto-input" type="file" accept="image/*" capture="environment" class="hidden">
          </label>
          <div id="et-photo-preview" style="display:none; margin-top:0.5rem;"></div>
        </div>
      </form>
    `,
    footerHtml: `
      <button type="button" class="ma-btn-secondary" data-close-drawer>Cancelar</button>
      <button type="submit" form="comp-form-edit-tree" id="et-btn-save" class="ma-btn-primary">Guardar cambios</button>
    `,
    onBind(root, close) {
      const selEsp = root.querySelector('#et-especie');
      const inpCod = root.querySelector('#et-codigo');
      const inpSci = root.querySelector('#et-cientifica');

      selEsp.addEventListener('change', () => {
        const opt = selEsp.selectedOptions[0];
        if (!opt) return;
        const sci = opt.getAttribute('data-sci');
        if (sci) inpSci.value = sci;
      });

      bindCoordenadasGps(root, 'et');

      root.querySelector('#et-foto-input').addEventListener('change', async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        try {
          pendingPhoto = await compressImageFile(file);
          root.querySelector('#et-photo-status').textContent = `Nueva imagen lista: ${pendingPhoto.name}`;
          const prev = root.querySelector('#et-photo-preview');
          prev.style.display = 'flex';
          prev.style.alignItems = 'center';
          prev.style.gap = '0.75rem';
          prev.innerHTML = `
            <img src="${pendingPhoto.base64}" alt="Vista previa" style="width:4.5rem; height:4.5rem; object-fit:cover; border-radius:var(--radius); border:1px solid var(--border);">
            <button type="button" id="et-remove-photo" class="ma-btn-danger-ghost">Quitar foto nueva</button>
          `;
          prev.querySelector('#et-remove-photo')?.addEventListener('click', () => {
            pendingPhoto = null;
            prev.style.display = 'none';
            prev.innerHTML = '';
            root.querySelector('#et-photo-status').textContent = 'JPG, PNG o WebP · Se optimiza automáticamente para evidencia CAR';
          });
        } catch (err) {
          notify(err.message, 'error');
        }
      });

      root.querySelector('#comp-form-edit-tree').addEventListener('submit', async (e) => {
        e.preventDefault();
        const btn = root.querySelector('#et-btn-save');
        btn.disabled = true;
        btn.textContent = 'Guardando...';
        try {
          await apiFetch(tenant.id, `/compensacion/individuos/${encodeURIComponent(ind.id)}`, {
            method: 'PUT',
            body: {
              codificacion: inpCod.value.trim().toUpperCase(),
              especie_comun: selEsp.value,
              especie_cientifica: inpSci.value.trim(),
              fecha_siembra: root.querySelector('#et-fecha').value,
              altura_inicial: parseFloat(root.querySelector('#et-hini').value || '0') || 0,
              altura_actual: parseFloat(root.querySelector('#et-hact').value || '0') || 0,
              estado_fitosanitario: root.querySelector('#et-estado').value,
              ...readCoordenadasValues(root, 'et'),
              observaciones: root.querySelector('#et-obs').value.trim(),
              foto_principal_base64: pendingPhoto?.base64 || null,
              foto_principal_name: pendingPhoto?.name || null
            }
          });
          notify(`Individuo ${inpCod.value.trim().toUpperCase()} actualizado correctamente.`);
          close();
          onSaved();
        } catch (err) {
          notify(err.message, 'error');
          btn.disabled = false;
          btn.textContent = 'Guardar cambios';
        }
      });
    }
  });
}

function renderInventoryList() {
    const all = data.individuos || [];
    const list = applyFilters(all).slice().sort(compareCodificacionNatural);
    if (countBadge) {
      countBadge.textContent = list.length === all.length
        ? `${fmtInt(all.length)} individuos`
        : `${fmtInt(list.length)} de ${fmtInt(all.length)}`;
    }

    if (all.length === 0) {
      invMount.innerHTML = `
        <div class="ma-empty">
          <span style="color:var(--primary);">${icon('tree', 32)}</span>
          <strong style="color:var(--foreground); font-size:0.9375rem;">Aún no hay árboles registrados en el inventario</strong>
          <p style="margin:0; max-width:34rem; font-size:0.8125rem;">
            Registra tu primer individuo manualmente o usa <strong>Carga Masiva</strong> para generar los bloques iniciales de las 5 especies nativas (400 árboles).
          </p>
          <div style="display:flex; flex-wrap:wrap; gap:0.5rem; margin-top:0.25rem;">
            <button type="button" id="empty-btn-new" class="ma-btn-primary">${icon('plus', 15)} Registrar Nuevo Individuo</button>
            <button type="button" id="empty-btn-bulk" class="ma-btn-secondary">${icon('upload', 15)} Carga Masiva Inicial</button>
          </div>
        </div>
      `;
      invMount.querySelector('#empty-btn-new')?.addEventListener('click', () => openNew());
      invMount.querySelector('#empty-btn-bulk')?.addEventListener('click', () => openBulkImportDrawer(tenant, especies, reloadAll));
      return;
    }

    if (list.length === 0) {
      invMount.innerHTML = `
        <div class="ma-empty">
          <p style="margin:0; font-size:0.875rem;">Ningún individuo coincide con los filtros activos.</p>
          <button type="button" id="empty-btn-reset" class="ma-btn-secondary">Restablecer filtros</button>
        </div>
      `;
      invMount.querySelector('#empty-btn-reset')?.addEventListener('click', resetFilters);
      return;
    }

    invMount.innerHTML = `
      <div class="comp-desktop-table ma-table-wrap">
        <table class="ma-table">
          <thead>
            <tr>
              <th>Codificación</th>
              <th>Especie</th>
              <th>Fecha siembra</th>
              <th>Estado fitosanitario</th>
              <th>Último mantenimiento</th>
              <th class="num">Altura actual</th>
              <th style="text-align:right;">Acciones</th>
            </tr>
          </thead>
          <tbody>
            ${list.map((ind) => {
              const delta = Number(ind.altura_actual || 0) - Number(ind.altura_inicial || 0);
              return `
                <tr>
                  <td>
                    <button type="button" data-open-bit="${esc(ind.id)}" style="background:none; border:0; padding:0; cursor:pointer; text-align:left;">
                      <span class="comp-code" style="color:var(--primary); text-decoration:underline; text-underline-offset:2px;">${esc(ind.codificacion)}</span>
                    </button>
                    ${ind.total_fotos > 0 ? `<div class="ma-hint tabular-nums">${ind.total_fotos} foto${ind.total_fotos === 1 ? '' : 's'}</div>` : ''}
                  </td>
                  <td>
                    <div style="font-weight:600; color:var(--foreground);">${esc(ind.especie_comun)}</div>
                    <div class="comp-sci">${esc(ind.especie_cientifica)}</div>
                    ${formatCoordenadasResumen(ind) ? `<div class="ma-hint" style="font-family:var(--font-mono); font-size:0.7rem; margin-top:0.15rem;">📍 ${esc(formatCoordenadasResumen(ind))}</div>` : ''}
                  </td>
                  <td class="tabular-nums">${esc(ind.fecha_siembra || '—')}</td>
                  <td>${estadoBadgeHtml(ind.estado_fitosanitario)}</td>
                  <td>
                    ${ind.ultimo_mantenimiento
                      ? `<div class="tabular-nums" style="font-weight:500;">${esc(ind.ultimo_mantenimiento)}</div>
                         <div class="ma-hint">${ind.total_registros} visita${ind.total_registros === 1 ? '' : 's'}</div>`
                      : `<span class="ma-hint">Sin mantenimiento</span>`}
                  </td>
                  <td class="num">
                    <div style="font-weight:600;">${fmtNum(ind.altura_actual, 1)} cm</div>
                    ${delta !== 0 ? `<div class="ma-hint" style="color:${delta > 0 ? 'var(--ok-fg)' : 'var(--warn-fg)'};">${delta > 0 ? '+' : ''}${fmtNum(delta, 1)} cm</div>` : ''}
                  </td>
                  <td style="text-align:right;">
                    <div style="display:inline-flex; align-items:center; gap:0.375rem;">
                      <button type="button" class="ma-btn-secondary" style="min-height:2rem; padding:0 0.625rem; font-size:0.75rem;" data-edit-ind="${esc(ind.id)}">
                        ✏️ Editar
                      </button>
                      <button type="button" class="ma-btn-secondary" style="min-height:2rem; padding:0 0.75rem; font-size:0.75rem;" data-open-bit="${esc(ind.id)}">
                        ${icon('book', 14)} Ver Bitácora
                      </button>
                    </div>
                  </td>
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
      </div>

      <div class="comp-mobile-cards">
        ${list.map((ind) => `
          <div class="comp-tree-card">
            <div class="comp-tree-card-head">
              <div>
                <div class="comp-code">${esc(ind.codificacion)}</div>
                <div style="font-weight:600; font-size:0.875rem; color:var(--foreground);">${esc(ind.especie_comun)}</div>
                <div class="comp-sci">${esc(ind.especie_cientifica)}</div>
              </div>
              ${estadoBadgeHtml(ind.estado_fitosanitario, true)}
            </div>
            <div class="comp-tree-card-meta tabular-nums">
              <div>Siembra: <strong>${esc(ind.fecha_siembra || '—')}</strong></div>
              <div>Altura: <strong>${fmtNum(ind.altura_actual, 1)} cm</strong></div>
              <div>Últ. mant.: <strong>${esc(ind.ultimo_mantenimiento || 'Sin visitas')}</strong></div>
              <div>Bitácora: <strong>${ind.total_registros} reg · ${ind.total_fotos} fotos</strong></div>
              ${formatCoordenadasResumen(ind) ? `<div style="grid-column:1 / -1; font-family:var(--font-mono); font-size:0.7rem;">📍 ${esc(formatCoordenadasResumen(ind))}</div>` : ''}
            </div>
            <div style="display:grid; grid-template-columns:1fr 1fr; gap:0.5rem;">
              <button type="button" class="ma-btn-secondary" style="width:100%; min-height:2.625rem;" data-edit-ind="${esc(ind.id)}">
                ✏️ Editar
              </button>
              <button type="button" class="ma-btn-primary" style="width:100%; min-height:2.625rem;" data-open-bit="${esc(ind.id)}">
                ${icon('book', 15)} Ver Bitácora
              </button>
            </div>
          </div>
        `).join('')}
      </div>
    `;

    invMount.querySelectorAll('[data-edit-ind]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const indObj = all.find((x) => x.id === btn.getAttribute('data-edit-ind'));
        if (indObj) openEditIndividualDrawer(tenant, indObj, especies, reloadAll);
      });
    });

    invMount.querySelectorAll('[data-open-bit]').forEach((btn) => {
      btn.addEventListener('click', () => {
        openIndividualBitacoraDrawer(tenant, btn.getAttribute('data-open-bit'), especies, reloadAll);
      });
    });
  }

  function resetFilters() {
    filters.search = '';
    filters.especie = 'ALL';
    filters.estado = 'ALL';
    filters.desde = '';
    filters.hasta = '';
    container.querySelector('#flt-search').value = '';
    container.querySelector('#flt-especie').value = 'ALL';
    container.querySelector('#flt-estado').value = 'ALL';
    container.querySelector('#flt-desde').value = '';
    container.querySelector('#flt-hasta').value = '';
    renderInventoryList();
  }

  container.querySelector('#flt-search')?.addEventListener('input', (e) => { filters.search = e.target.value; renderInventoryList(); });
  container.querySelector('#flt-especie')?.addEventListener('change', (e) => { filters.especie = e.target.value; renderInventoryList(); });
  container.querySelector('#flt-estado')?.addEventListener('change', (e) => { filters.estado = e.target.value; renderInventoryList(); });
  container.querySelector('#flt-desde')?.addEventListener('change', (e) => { filters.desde = e.target.value; renderInventoryList(); });
  container.querySelector('#flt-hasta')?.addEventListener('change', (e) => { filters.hasta = e.target.value; renderInventoryList(); });
  container.querySelector('#flt-clear')?.addEventListener('click', resetFilters);

  renderInventoryList();
}
