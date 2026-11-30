// =============================================================================
// DOCTOR PYME SG-SST — PIPELINE CENTRALIZADO DE OPTIMIZACIÓN Y SUBIDA DE ARCHIVOS
// - Validación previa de extensiones peligrosas, magic bytes y límites de tamaño
// - Redimensión + limpieza de EXIF/GPS + WebP en cliente antes de subir
// - Sanitización XSS de SVG
// - Subida centralizada a POST /api/files con deduplicación SHA-256 y replace_file_id
// - Indicador visual discreto de ahorro en todos los módulos
// =============================================================================

export const UPLOAD_LIMITS = {
  image: 10 * 1024 * 1024, // 10 MB
  svg: 5 * 1024 * 1024,    // 5 MB
  document: 15 * 1024 * 1024, // 15 MB (PDF, Office, CSV, Excel)
  audio: 20 * 1024 * 1024, // 20 MB
  video: 50 * 1024 * 1024  // 50 MB
};

const BLOCKED_EXT_RE = /\.(exe|dll|bat|cmd|com|msi|scr|sh|bash|zsh|ps1|vbs|php|phtml|js|mjs|cjs|html|htm|xhtml|jar|apk|dmg|app|so|dylib)$/i;

export const IMAGE_PRESETS = {
  photo:     { maxDim: 1600, quality: 0.76, minQuality: 0.72, targetBytes: 220 * 1024, preserveAlpha: false },
  evidence:  { maxDim: 1600, quality: 0.76, minQuality: 0.72, targetBytes: 220 * 1024, preserveAlpha: false },
  diagram:   { maxDim: 1200, quality: 0.78, minQuality: 0.72, targetBytes: 220 * 1024, preserveAlpha: true },
  logo:      { maxDim: 1200, quality: 0.78, minQuality: 0.70, targetBytes: 75 * 1024,  preserveAlpha: true },
  signature: { maxDim: 800,  quality: 0.78, minQuality: 0.70, targetBytes: 60 * 1024,  preserveAlpha: true }
};

export function formatBytes(bytes) {
  const n = Number(bytes || 0);
  if (!Number.isFinite(n) || n <= 0) return '0 B';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

function getApiBasePrefix() {
  if (typeof window !== 'undefined' && window.location && window.location.pathname.startsWith('/sst')) {
    return '/sst';
  }
  return '';
}

function getAuthHeaders(extra = {}) {
  const headers = { ...extra };
  try {
    if (typeof window !== 'undefined' && window.auth && typeof window.auth.getAuthHeaders === 'function') {
      return window.auth.getAuthHeaders(headers);
    }
    const token = typeof localStorage !== 'undefined' ? (localStorage.getItem('DOCTOR_PYME_JWT') || localStorage.getItem('dp_jwt_token') || '') : '';
    if (token) headers.Authorization = `Bearer ${token}`;
  } catch { /* ignore */ }
  return headers;
}

export function extractFileIdFromUrl(urlOrId) {
  if (!urlOrId || typeof urlOrId !== 'string') return '';
  const m = urlOrId.match(/(?:\/sst)?\/api\/files\/(fil_[a-zA-Z0-9_-]+)/);
  if (m) return m[1];
  if (/^fil_[a-zA-Z0-9_-]+$/.test(urlOrId)) return urlOrId;
  return '';
}

/**
 * Valida extensión, magic bytes iniciales y límites antes de subir
 */
export async function validateFileClient(file) {
  if (!file) throw new Error('No se seleccionó ningún archivo.');
  const name = String(file.name || 'archivo');
  const mime = String(file.type || '').toLowerCase();

  if (BLOCKED_EXT_RE.test(name)) {
    throw new Error(`Formato bloqueado por seguridad (${name}). No se permiten ejecutables ni scripts.`);
  }

  // Inspeccionar los primeros 32 bytes para bloquear ejecutables camuflados (MZ, ELF, Mach-O, #!, <?php, <script)
  if (typeof file.slice === 'function' && typeof file.arrayBuffer === 'function') {
    const buf = await file.slice(0, 64).arrayBuffer();
    const u8 = new Uint8Array(buf);
    if (u8.length >= 2 && u8[0] === 0x4D && u8[1] === 0x5A) {
      throw new Error('Archivo bloqueado por seguridad: se detectó firma ejecutable (MZ).');
    }
    if (u8.length >= 4 && u8[0] === 0x7F && u8[1] === 0x45 && u8[2] === 0x4C && u8[3] === 0x46) {
      throw new Error('Archivo bloqueado por seguridad: se detectó binario ELF.');
    }
    if (u8.length >= 2 && u8[0] === 0x23 && u8[1] === 0x21) {
      throw new Error('Archivo bloqueado por seguridad: script (#!) no permitido.');
    }
    const headAscii = Array.from(u8).map((c) => (c >= 32 && c < 127 ? String.fromCharCode(c) : ' ')).join('').trim().toLowerCase();
    if (headAscii.startsWith('<?php') || headAscii.startsWith('<!doctype html') || headAscii.startsWith('<html') || headAscii.startsWith('<script')) {
      throw new Error('Archivo bloqueado por seguridad: código HTML/Script no permitido.');
    }
  }

  const isVideo = mime.startsWith('video/') || /\.(mp4|mov|webm|m4v|avi|mkv)$/i.test(name);
  const isAudio = mime.startsWith('audio/') || /\.(mp3|wav|ogg|m4a|flac)$/i.test(name);
  const isSvg   = mime.includes('svg') || /\.svg$/i.test(name);
  const isImage = !isSvg && (mime.startsWith('image/') || /\.(jpg|jpeg|png|webp|heic|heif|avif|gif|bmp)$/i.test(name));

  const limit = isVideo ? UPLOAD_LIMITS.video
    : isAudio ? UPLOAD_LIMITS.audio
    : isSvg   ? UPLOAD_LIMITS.svg
    : isImage ? UPLOAD_LIMITS.image
    : UPLOAD_LIMITS.document;

  if (file.size > limit) {
    throw new Error(`El archivo "${name}" (${formatBytes(file.size)}) supera el límite máximo permitido de ${formatBytes(limit)}.`);
  }

  return { isVideo, isAudio, isSvg, isImage, name, mime, size: file.size };
}

export function sanitizeSvgText(rawSvg) {
  let svg = String(rawSvg || '');
  svg = svg.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
  svg = svg.replace(/<foreignObject\b[^>]*>[\s\S]*?<\/foreignObject>/gi, '');
  svg = svg.replace(/<(iframe|object|embed|applet|meta|link)\b[^>]*>[\s\S]*?<\/\1>/gi, '');
  svg = svg.replace(/<(script|iframe|object|embed|applet|meta|link)\b[^>]*\/?>/gi, '');
  svg = svg.replace(/\s+on[a-z0-9_-]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  svg = svg.replace(/(href|xlink:href|src)\s*=\s*(["'])\s*(?:javascript:|vbscript:|data:\s*text\/html)[^"']*\2/gi, '$1=""');
  svg = svg.replace(/<!--[\s\S]*?-->/g, '').replace(/>\s+</g, '><').trim();
  return svg;
}

export function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('No se pudo leer el archivo seleccionado.'));
    reader.readAsDataURL(file);
  });
}

function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('No se pudo serializar el archivo optimizado.'));
    reader.readAsDataURL(blob);
  });
}

function canvasToBestDataUrl(canvas, quality, preserveAlpha) {
  let mime = 'image/webp';
  let dataUrl = canvas.toDataURL(mime, quality);
  if (!dataUrl || !dataUrl.startsWith('data:image/webp')) {
    mime = preserveAlpha ? 'image/png' : 'image/jpeg';
    dataUrl = preserveAlpha ? canvas.toDataURL('image/png') : canvas.toDataURL('image/jpeg', quality);
  }
  return { dataUrl, mime, approxBytes: Math.round((dataUrl.split(',')[1] || '').length * 0.75) };
}

/**
 * Optimiza imagen (File/Blob/DataURL) en navegador: redimensiona, elimina EXIF/GPS y convierte a WebP
 */
export async function optimizeImageClient(fileOrDataUrl, category = 'photo', overrides = {}) {
  const preset = { ...(IMAGE_PRESETS[category] || IMAGE_PRESETS.photo), ...overrides };
  const originalBytes = (fileOrDataUrl && typeof fileOrDataUrl.size === 'number')
    ? fileOrDataUrl.size
    : (typeof fileOrDataUrl === 'string' ? Math.round((fileOrDataUrl.split(',')[1] || '').length * 0.75) : 0);
  const origName = (fileOrDataUrl && fileOrDataUrl.name) ? fileOrDataUrl.name : `${category}.webp`;

  // SVG: sanitizar y minificar sin rasterizar
  if ((fileOrDataUrl && fileOrDataUrl.type === 'image/svg+xml') || /\.svg$/i.test(origName) || (typeof fileOrDataUrl === 'string' && fileOrDataUrl.includes('image/svg+xml'))) {
    const rawText = typeof fileOrDataUrl === 'string'
      ? (fileOrDataUrl.includes(';base64,') ? atob(fileOrDataUrl.split(',')[1]) : decodeURIComponent(fileOrDataUrl.split(',')[1] || ''))
      : await fileOrDataUrl.text();
    const cleanSvg = sanitizeSvgText(rawText);
    const svgBlob = new Blob([cleanSvg], { type: 'image/svg+xml' });
    const dataUrl = await blobToDataUrl(svgBlob);
    return {
      ok: true,
      dataUrl,
      blob: svgBlob,
      mime: 'image/svg+xml',
      fileName: origName.endsWith('.svg') ? origName : `${origName.replace(/\.[^.]+$/, '')}.svg`,
      originalBytes,
      compressedBytes: svgBlob.size,
      savingsPct: originalBytes > 0 ? Math.max(0, Number(((1 - svgBlob.size / originalBytes) * 100).toFixed(1))) : 0
    };
  }

  let bitmap = null;
  let imgEl = null;
  let width = 0;
  let height = 0;

  try {
    if (typeof createImageBitmap === 'function' && fileOrDataUrl instanceof Blob) {
      bitmap = await createImageBitmap(fileOrDataUrl, { imageOrientation: 'from-image' });
      width = bitmap.width;
      height = bitmap.height;
    }
  } catch {
    bitmap = null;
  }

  if (!bitmap) {
    const srcUrl = typeof fileOrDataUrl === 'string' ? fileOrDataUrl : await readFileAsDataUrl(fileOrDataUrl);
    imgEl = await new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Imagen inválida o formato no soportado por el navegador (se optimizará en servidor).'));
      img.src = srcUrl;
    });
    width = imgEl.naturalWidth || imgEl.width;
    height = imgEl.naturalHeight || imgEl.height;
  }

  if (width > preset.maxDim || height > preset.maxDim) {
    const ratio = Math.min(preset.maxDim / width, preset.maxDim / height);
    width = Math.max(1, Math.round(width * ratio));
    height = Math.max(1, Math.round(height * ratio));
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!preset.preserveAlpha) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
  }
  ctx.drawImage(bitmap || imgEl, 0, 0, width, height);
  if (bitmap && typeof bitmap.close === 'function') bitmap.close();

  // Compresión adaptativa manteniendo texto/sellos legibles (0.72 - 0.78)
  let q = preset.quality;
  let encoded = canvasToBestDataUrl(canvas, q, preset.preserveAlpha);
  while (encoded.approxBytes > preset.targetBytes && q > preset.minQuality) {
    q = Math.max(preset.minQuality, Number((q - 0.04).toFixed(2)));
    encoded = canvasToBestDataUrl(canvas, q, preset.preserveAlpha);
  }

  const blob = await new Promise((resolve) => {
    canvas.toBlob((b) => resolve(b), encoded.mime, q);
  });

  const compressedBytes = blob ? blob.size : encoded.approxBytes;
  const ext = encoded.mime === 'image/webp' ? '.webp' : (encoded.mime === 'image/png' ? '.png' : '.jpg');
  const cleanBase = origName.replace(/\.[^.]+$/, '') || category;

  return {
    ok: true,
    dataUrl: encoded.dataUrl,
    blob,
    mime: encoded.mime,
    fileName: `${cleanBase}${ext}`,
    width,
    height,
    originalBytes,
    compressedBytes,
    savingsPct: originalBytes > 0 ? Math.max(0, Number(((1 - compressedBytes / originalBytes) * 100).toFixed(1))) : 0
  };
}

/**
 * Optimiza firma desde <canvas> o DataURL: recorte automático (auto-crop), máx 800px, transparencia preservada en WebP
 */
export async function optimizeSignatureCanvas(canvasOrDataUrl, maxDim = 800) {
  if (!canvasOrDataUrl) return null;

  let sourceCanvas = canvasOrDataUrl;
  if (typeof canvasOrDataUrl === 'string') {
    const img = await new Promise((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error('Trazo de firma inválido'));
      i.src = canvasOrDataUrl;
    });
    const c = document.createElement('canvas');
    c.width = img.naturalWidth || img.width || 400;
    c.height = img.naturalHeight || img.height || 140;
    c.getContext('2d').drawImage(img, 0, 0);
    sourceCanvas = c;
  }

  const ctx = sourceCanvas.getContext('2d');
  const w = sourceCanvas.width;
  const h = sourceCanvas.height;
  const data = ctx.getImageData(0, 0, w, h).data;

  let minX = w, minY = h, maxX = 0, maxY = 0;
  let hasInk = false;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4;
      const a = data[idx + 3];
      const isWhiteBg = data[idx] > 245 && data[idx + 1] > 245 && data[idx + 2] > 245;
      if (a > 20 && !isWhiteBg) {
        hasInk = true;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (!hasInk) return null;

  const pad = 12;
  minX = Math.max(0, minX - pad);
  minY = Math.max(0, minY - pad);
  maxX = Math.min(w, maxX + pad);
  maxY = Math.min(h, maxY + pad);

  let cw = Math.max(1, maxX - minX);
  let ch = Math.max(1, maxY - minY);
  let targetW = cw;
  let targetH = ch;
  if (targetW > maxDim || targetH > maxDim) {
    const ratio = Math.min(maxDim / targetW, maxDim / targetH);
    targetW = Math.max(1, Math.round(targetW * ratio));
    targetH = Math.max(1, Math.round(targetH * ratio));
  }

  const out = document.createElement('canvas');
  out.width = targetW;
  out.height = targetH;
  out.getContext('2d').drawImage(sourceCanvas, minX, minY, cw, ch, 0, 0, targetW, targetH);

  const encoded = canvasToBestDataUrl(out, 0.78, true);
  return {
    ok: true,
    dataUrl: encoded.dataUrl,
    mime: encoded.mime,
    width: targetW,
    height: targetH,
    sizeBytes: encoded.approxBytes
  };
}

/**
 * Pipeline completo: valida + optimiza en navegador + sube a POST /api/files + muestra feedback discreto
 */
export async function uploadOptimizedFile(input, options = {}) {
  const {
    companyId = '',
    category = 'evidence',
    moduleName = 'general',
    replaceFileId = '',
    filename = '',
    showFeedback = true,
    feedbackContainer = null
  } = options;

  let originalBytes = 0;
  let originalName = filename || 'archivo';
  let payloadDataUrl = '';
  let payloadMime = '';
  let sendName = originalName;

  if (typeof HTMLCanvasElement !== 'undefined' && input instanceof HTMLCanvasElement) {
    const rawPng = input.toDataURL('image/png');
    originalBytes = Math.round((rawPng.split(',')[1] || '').length * 0.75);
    const sig = await optimizeSignatureCanvas(input, 800);
    if (!sig) throw new Error('Por favor realiza tu firma antes de guardar.');
    payloadDataUrl = sig.dataUrl;
    payloadMime = sig.mime;
    originalName = filename || 'firma.webp';
    sendName = originalName;
  } else if (typeof input === 'string' && input.startsWith('data:')) {
    originalBytes = Math.round((input.split(',')[1] || '').length * 0.75);
    payloadMime = (input.match(/^data:([^;,]+)/) || [])[1] || 'application/octet-stream';
    if (payloadMime.startsWith('image/')) {
      try {
        const opt = await optimizeImageClient(input, category);
        payloadDataUrl = opt.dataUrl;
        payloadMime = opt.mime;
        sendName = filename || opt.fileName;
      } catch {
        payloadDataUrl = input;
        sendName = filename || 'imagen.bin';
      }
    } else {
      payloadDataUrl = input;
      sendName = filename || 'archivo.bin';
    }
  } else {
    // File / Blob
    const meta = await validateFileClient(input);
    originalBytes = meta.size;
    originalName = filename || meta.name;
    sendName = originalName;
    payloadMime = meta.mime;

    if (meta.isImage || meta.isSvg) {
      try {
        const opt = await optimizeImageClient(input, category);
        payloadDataUrl = opt.dataUrl;
        payloadMime = opt.mime;
        sendName = opt.fileName;
      } catch {
        // ej. HEIC en Chrome -> enviar binario para optimización en servidor (libvips/cwebp)
        payloadDataUrl = await readFileAsDataUrl(input);
      }
    } else {
      payloadDataUrl = await readFileAsDataUrl(input);
    }
  }

  const endpoint = `${getApiBasePrefix()}/api/files`;
  const resp = await fetch(endpoint, {
    method: 'POST',
    headers: getAuthHeaders({
      'Content-Type': 'application/json',
      ...(companyId ? { 'X-Tenant-Id': companyId } : {})
    }),
    body: JSON.stringify({
      company_id: companyId,
      filename: sendName,
      original_name: originalName,
      original_bytes_client: originalBytes,
      mime_type: payloadMime,
      category,
      module_name: moduleName,
      replace_file_id: extractFileIdFromUrl(replaceFileId) || replaceFileId || '',
      data_url: payloadDataUrl
    })
  });

  const json = await resp.json().catch(() => ({}));
  if (!resp.ok || !json.ok || !json.file) {
    const errMsg = json.error || `Error HTTP ${resp.status} al optimizar y guardar el archivo.`;
    if (showFeedback) showOptimizationFeedback({ ok: false, error: errMsg }, feedbackContainer);
    throw new Error(errMsg);
  }

  const f = json.file;
  // Calcular ahorro total extremo-a-extremo (cliente + servidor)
  const trueOrig = Math.max(originalBytes || 0, f.original_bytes || 0);
  const finalDisk = f.disk_bytes || f.optimized_bytes || 0;
  const totalSaved = Math.max(0, trueOrig - finalDisk);
  const totalPct = trueOrig > 0 ? Number(((totalSaved / trueOrig) * 100).toFixed(1)) : (f.savings_pct || 0);

  const enriched = {
    ...f,
    original_bytes_total: trueOrig,
    savings_pct_total: totalPct,
    feedback_text: f.deduplicated
      ? `Deduplicado SHA-256 · 0 B adicionales (${formatBytes(finalDisk)} reutilizado)`
      : (totalSaved > 0
          ? `Optimizado: ${formatBytes(trueOrig)} → ${formatBytes(finalDisk)} (-${Math.round(totalPct)}%)`
          : `Guardado seguro: ${formatBytes(finalDisk)}`)
  };

  if (showFeedback) {
    showOptimizationFeedback({ ok: true, file: enriched }, feedbackContainer);
  }

  return enriched;
}

export async function deleteServerFile(fileIdOrUrl, companyId = '') {
  const fid = extractFileIdFromUrl(fileIdOrUrl);
  if (!fid) return false;
  try {
    const url = `${getApiBasePrefix()}/api/files/${encodeURIComponent(fid)}${companyId ? `?company_id=${encodeURIComponent(companyId)}` : ''}`;
    const resp = await fetch(url, {
      method: 'DELETE',
      headers: getAuthHeaders(companyId ? { 'X-Tenant-Id': companyId } : {})
    });
    return resp.ok;
  } catch {
    return false;
  }
}

/**
 * Muestra un indicador discreto y elegante de compresión/deduplicación (toast flotante o pill inline)
 */
export function showOptimizationFeedback(result, inlineContainer = null) {
  if (typeof document === 'undefined') return;
  const isErr = !result || result.ok === false;
  const text = isErr
    ? (result?.error || 'No se pudo procesar el archivo.')
    : (result?.file?.feedback_text || result?.feedback_text || 'Archivo optimizado.');

  if (inlineContainer) {
    const el = typeof inlineContainer === 'string' ? document.querySelector(inlineContainer) : inlineContainer;
    if (el) {
      el.textContent = text;
      el.className = isErr
        ? 'text-[11px] font-semibold text-rose-600 mt-1 block'
        : 'text-[11px] font-semibold text-emerald-700 mt-1 block';
      el.style.display = 'block';
    }
  }

  // Toast flotante discreto en esquina inferior derecha (no bloqueante)
  const toastId = 'dp-file-optimizer-toast';
  const prev = document.getElementById(toastId);
  if (prev) prev.remove();

  const toast = document.createElement('div');
  toast.id = toastId;
  toast.setAttribute('role', 'status');
  toast.setAttribute('aria-live', 'polite');
  toast.style.cssText = [
    'position:fixed', 'right:16px', 'bottom:18px', 'z-index:9999',
    'max-width:360px', 'padding:10px 14px', 'border-radius:12px',
    'font-size:12px', 'font-weight:600', 'line-height:1.35',
    'display:flex', 'align-items:center', 'gap:8px',
    'box-shadow:0 10px 25px -5px rgba(15,23,42,0.22)',
    'transition:opacity 0.25s ease, transform 0.25s ease',
    isErr
      ? 'background:#fef2f2;color:#991b1b;border:1px solid #fecaca;'
      : 'background:#0f172a;color:#ecfdf5;border:1px solid #10b981;'
  ].join(';');

  const dot = document.createElement('span');
  dot.style.cssText = `width:8px;height:8px;border-radius:999px;flex-shrink:0;background:${isErr ? '#ef4444' : '#10b981'};`;
  const span = document.createElement('span');
  span.textContent = text;
  toast.appendChild(dot);
  toast.appendChild(span);
  document.body.appendChild(toast);

  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transform = 'translateY(6px)';
    setTimeout(() => toast.remove(), 260);
  }, isErr ? 5500 : 3800);
}

// Exponer helper en window para componentes legacy / handlers inline
if (typeof window !== 'undefined') {
  window.dpFileOptimizer = {
    uploadOptimizedFile,
    optimizeImageClient,
    optimizeSignatureCanvas,
    validateFileClient,
    deleteServerFile,
    showOptimizationFeedback,
    formatBytes,
    extractFileIdFromUrl
  };
}
