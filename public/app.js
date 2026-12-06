// The only script on guides.anantf.com. Installable, never prompted; no page text is ever handled here.
addEventListener('beforeinstallprompt', (e) => e.preventDefault());
document.addEventListener('touchstart', () => {}, { passive: true }); // iOS press states
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
