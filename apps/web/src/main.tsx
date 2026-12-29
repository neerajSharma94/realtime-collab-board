import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RouterProvider } from 'react-router';
import { Toaster } from 'sonner';
import { router } from './App';
import { TooltipProvider } from './components/ui/Tooltip';
import { persister, queryClient } from './lib/queryClient';
import './styles/index.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <PersistQueryClientProvider client={queryClient} persistOptions={{ persister, maxAge: 1000 * 60 * 60 * 24 * 7, buster: 'v1' }}>
      <TooltipProvider>
        <RouterProvider router={router} />
        <Toaster
          position="bottom-center"
          toastOptions={{ className: '!rounded-xl !border-line !bg-paper !font-sans !shadow-lift', style: { fontFamily: 'var(--font-sans)' } }}
        />
      </TooltipProvider>
    </PersistQueryClientProvider>
  </StrictMode>,
);
