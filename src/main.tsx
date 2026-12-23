import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import {registerSW} from 'virtual:pwa-register';
import App from './App.tsx';
import {ChunkErrorBoundary} from './components/loaders/ChunkErrorBoundary';
import {triggerChunkReloadOnce} from './utils/loading/lazyWithRetry';
import './index.css';

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e: Event) => {
    e.preventDefault();
    window.__iismmDeferredPrompt = e as any;
  });
  window.addEventListener('vite:preloadError', (event: Event) => {
    if (triggerChunkReloadOnce()) {
      event.preventDefault();
    }
  });
  if (import.meta.env.DEV && 'serviceWorker' in navigator) {
    navigator.serviceWorker
      .getRegistrations()
      .then((regs) => {
        regs.forEach((reg) => {
          void reg.unregister();
        });
      })
      .catch(() => null);
  } else {
    registerSW({ immediate: true });
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ChunkErrorBoundary>
      <App />
    </ChunkErrorBoundary>
  </StrictMode>,
);
