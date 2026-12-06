// Service worker for installing only: it caches nothing (locked pages must never be stored on the device) and
// handles no requests, so every page comes from the network.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
