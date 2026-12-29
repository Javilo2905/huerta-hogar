// Service Worker mínimo para habilitar instalación PWA de Huerta Hogar - NOC
self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', () => {
  // Passthrough de red para mantener datos del NOC siempre actualizados
});
