import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import './index.css';

if (import.meta.env.PROD) {
  registerSW({ immediate: true });
} else if (typeof window !== 'undefined') {
  if ('serviceWorker' in navigator) {
    void navigator.serviceWorker.getRegistrations().then((regs) => {
      regs.forEach((reg) => {
        void reg.unregister();
      });
    });
  }
  if ('caches' in window) {
    void caches.keys().then((keys) => {
      keys
        .filter((k) => k.includes('workbox') || k.includes('precache'))
        .forEach((k) => {
          void caches.delete(k);
        });
    });
  }
}

window.addEventListener('vite:preloadError', () => {
  window.location.reload();
});

type GmpWindowState = Window & {
  gm_authFailure?: () => void;
  __GMP_QUOTA_EXCEEDED__?: boolean;
  __GMP_MAP_ERROR__?: string | null;
};

const gmpWin = window as unknown as GmpWindowState;

const dispatchQuotaExceeded = () => {
  gmpWin.__GMP_QUOTA_EXCEEDED__ = true;
  queueMicrotask(() => {
    window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
  });
};

const dispatchMapError = (code: string) => {
  gmpWin.__GMP_MAP_ERROR__ = code;
  queueMicrotask(() => {
    window.dispatchEvent(new CustomEvent('gmp-map-error', { detail: { code } }));
  });
};

gmpWin.gm_authFailure = () => {
  dispatchQuotaExceeded();
  dispatchMapError('AuthFailure');
};

const GMP_ERROR_CODES = [
  'OverQuotaMapError',
  'QuotaExceededError',
  'BillingNotEnabledMapError',
  'RefererNotAllowedMapError',
  'ApiNotActivatedMapError',
  'InvalidKeyMapError',
  'ExpiredKeyMapError',
  'ApiProjectMapError',
  'NoApiKeys',
] as const;

const origConsoleError = console.error;
console.error = (...args: unknown[]) => {
  const msg = args.map((a) => String(a)).join(' ');
  const matchedCode = GMP_ERROR_CODES.find((c) => msg.includes(c));
  if (matchedCode || msg.includes('over-quota-map-error')) {
    const code = matchedCode ?? 'OverQuotaMapError';
    if (code === 'OverQuotaMapError' || code === 'QuotaExceededError') {
      dispatchQuotaExceeded();
    }
    dispatchMapError(code);
    console.warn(`[TerraNavGPS Premium] Google Maps SDK notice (${code}); showing recovery options.`);
    return;
  }
  origConsoleError.apply(console, args);
};

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>
);

