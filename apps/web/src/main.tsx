import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import { type ComponentType, type ReactNode, StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RouterProvider } from 'react-router';
import { Toaster } from 'sonner';
import { router } from './App';
import { TooltipProvider } from './components/ui/Tooltip';
import { persister, queryClient } from './lib/queryClient';
import './styles/index.css';

/** `Chrome` wraps the app with extra UI (only the static demo build passes one). */
function render(Chrome?: ComponentType<{ children: ReactNode }>) {
  const app = <RouterProvider router={router} />;
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <PersistQueryClientProvider client={queryClient} persistOptions={{ persister, maxAge: 1000 * 60 * 60 * 24 * 7, buster: 'v1' }}>
        <TooltipProvider>
          {Chrome ? <Chrome>{app}</Chrome> : app}
          <Toaster
            position="bottom-center"
            toastOptions={{ className: '!rounded-xl !border-line !bg-paper !font-sans !shadow-lift', style: { fontFamily: 'var(--font-sans)' } }}
          />
        </TooltipProvider>
      </PersistQueryClientProvider>
    </StrictMode>,
  );
}

if (import.meta.env.VITE_DEMO === '1') {
  // Static GitHub Pages build: install the in-browser backend before the first request.
  void import('./demo').then(async ({ bootDemo }) => render(await bootDemo()));
} else {
  render();
}
