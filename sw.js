// =============================================================================
// SERVICE WORKER: DOCTOR PYME SG-SST - PORTAL APP TRABAJADOR
// Network-First para el shell y APIs, con fallback offline resistente a ?v=...
// =============================================================================

const CACHE_NAME = 'doctor-pyme-v3.23';

const ASSETS_TO_CACHE = [
  './',
  './app.html',
  './index.html',
  './manifest.json',
  './manifest.webmanifest',
  './css/tokens.css',
  './css/styles.css',
  './css/shell.css',
  './css/minero.css',
  './css/saas-admin.css',
  './js/app.js',
  './js/shell.js',
  './js/services/accessControl.js',
  './js/services/fileOptimizer.js',
  './js/components/mineroAmbiental.js',
  './js/components/mineroCompensacion.js',
  './js/components/superAdminCompanies.js',
  './js/components/companyUsers.js',
  './favicon.svg',
  './favicon.ico',
  './assets/dr-sst-icon.svg',
  './assets/app-icon.png',
  './assets/apple-touch-icon.png',
  './assets/favicon-32.png',
  './assets/logo-horizontal.png',
  './assets/favicon.png',
  './js/auth.js',
  './js/store.js',
  './js/db.js',
  './js/components/dashboard.js',
  './js/components/companies.js',
  './js/components/companyPoliciesModal.js',
  './js/components/copasstCcl.js',
  './js/components/workerPortal.js',
  './js/components/documentViewer.js',
  './js/components/signatures.js',
  './js/components/training.js',
  './js/services/compressionService.js',
  './js/services/trainingReports.js'
];

// Instalación: Precargar shell de la aplicación y omitir espera
self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(ASSETS_TO_CACHE).catch((err) => {
        console.warn('[SW v3.7] Precarga parcial:', err);
      });
    })
  );
});

// Activación: Limpieza total de versiones obsoletas y tomar control inmediato
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.map((key) => {
          if (key !== CACHE_NAME) {
            return caches.delete(key);
          }
        })
      );
    }).then(() => self.clients.claim())
  );
});

// Interceptor HTTP: Network-First solo para mismo origen
self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);

  // No interceptar recursos de terceros (CDNs como Tailwind, Google Fonts, html2pdf)
  if (url.origin !== self.location.origin) {
    return;
  }

  // No interceptar la aplicación independiente Doctor Finanzas (/finanzas)
  if (url.pathname === '/finanzas' || url.pathname.startsWith('/finanzas/')) {
    return;
  }

  // No interceptar la aplicación independiente Doctor Project (/project)
  if (url.pathname === '/project' || url.pathname.startsWith('/project/')) {
    return;
  }

  // 1. Peticiones API: Network-First con fallback a caché o JSON offline
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/sst/api/') || req.method !== 'GET') {
    event.respondWith(
      fetch(req).catch(async () => {
        if (req.method === 'GET') {
          const cached = await caches.match(req, { ignoreSearch: true });
          if (cached) return cached;
        }
        return new Response(JSON.stringify({
          offline: true,
          error: 'Sin conexión con el servidor. Tus registros se sincronizarán al recuperar señal.'
        }), {
          status: 503,
          headers: { 'Content-Type': 'application/json' }
        });
      })
    );
    return;
  }

  // 2. Recursos propios (HTML, JS, CSS, assets): Network-First con ignoreSearch en fallback
  event.respondWith(
    fetch(req).then((networkResponse) => {
      if (networkResponse && networkResponse.status === 200 && networkResponse.type === 'basic') {
        const responseToCache = networkResponse.clone();
        caches.open(CACHE_NAME).then((cache) => cache.put(req, responseToCache));
      }
      return networkResponse;
    }).catch(async () => {
      const cached = await caches.match(req, { ignoreSearch: true });
      if (cached) return cached;
      return new Response('Recurso no disponible sin conexión.', { status: 503 });
    })
  );
});
