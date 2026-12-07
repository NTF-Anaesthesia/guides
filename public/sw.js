// Service worker for installing the app and carrying its version, nothing else: it caches nothing (locked pages must
// never be stored on the device) and handles no requests, so every page comes from the network. VERSION is stamped at
// each deploy (tools/stamp-versions.mjs); a new one takes over at once and app core's update/register.js (public/app.js)
// reloads the page once that loses nothing.
const VERSION = 'guides-dev';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
// app core's version question (update/register.js version()): answered on the port it sends.
self.addEventListener('message', (e) => {
  if (e.data && e.data.type === 'update:version' && e.ports && e.ports[0]) e.ports[0].postMessage({ version: VERSION });
});
