import type { User } from '@corkloom/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import { Navigate, Outlet, useLocation, useNavigate } from 'react-router';
import { Spinner } from '../components/ui/Spinner';
import { CommandPalette } from '../features/command/CommandPalette';
import { useNotificationStream } from '../features/notifications/useNotificationStream';
import { ApiError, api, qk } from './api';
import { clearLocalBoards } from './collab/session';

export function useMe() {
  return useQuery({
    queryKey: qk.me,
    queryFn: async () => (await api.me()).user,
    staleTime: 5 * 60_000,
    retry: (count, err) => !(err instanceof ApiError && err.status === 401) && count < 2,
  });
}

export function useCurrentUser(): User {
  const { data } = useMe();
  if (!data) throw new Error('useCurrentUser outside RequireAuth');
  return data;
}

export function useSignOut() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  return useCallback(async () => {
    await api.logout().catch(() => undefined);
    qc.clear();
    localStorage.removeItem('corkloom:query-cache');
    await clearLocalBoards();
    navigate('/login');
  }, [qc, navigate]);
}

export function FullScreenSpinner() {
  return (
    <div className="grid h-full place-items-center text-muted">
      <Spinner className="size-6" />
    </div>
  );
}

function AuthedOutlet() {
  useNotificationStream();
  return (
    <>
      <Outlet />
      <CommandPalette />
    </>
  );
}

export function RequireAuth() {
  const { data, isPending, error } = useMe();
  const location = useLocation();
  if (data) return <AuthedOutlet />;
  if (isPending) return <FullScreenSpinner />;
  if (error instanceof ApiError && error.status === 401) {
    return <Navigate to={`/login?next=${encodeURIComponent(location.pathname + location.search)}`} replace />;
  }
  return (
    <div className="grid h-full place-items-center p-6 text-center">
      <div>
        <h1 className="text-xl font-semibold">Can’t reach Corkloom</h1>
        <p className="mt-1 text-sm text-muted">{error?.message ?? 'Check your connection and try again.'}</p>
      </div>
    </div>
  );
}
