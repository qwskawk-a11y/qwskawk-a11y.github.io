import { createEngine, DEMO_BANNER, STORAGE_KEY } from '../shared/engine.js';

const engine = createEngine();
window.__demoEngine = engine;
window.__DEMO_BANNER = DEMO_BANNER;
window.addEventListener('storage', (e) => {
  if (e.key === STORAGE_KEY) location.reload();
});

const s = document.createElement('script');
s.src = new URL('admin.js', import.meta.url).href;
document.body.appendChild(s);
