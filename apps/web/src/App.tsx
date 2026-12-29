import { Outlet, createBrowserRouter } from 'react-router';
import { RequireAuth } from './lib/auth';
import { BoardPage } from './pages/BoardPage';
import { HomePage } from './pages/HomePage';
import { LoginPage } from './pages/LoginPage';
import { NotFoundPage } from './pages/NotFoundPage';
import { RegisterPage } from './pages/RegisterPage';
import { WorkspacePage } from './pages/WorkspacePage';

// '/' in the normal build; '/realtime-collab-board/' in the GitHub Pages demo build.
const basename = import.meta.env.BASE_URL.replace(/\/$/, '') || undefined;

export const router = createBrowserRouter(
  [
    {
      element: <Outlet />,
      children: [
        { path: '/login', element: <LoginPage /> },
        { path: '/register', element: <RegisterPage /> },
        {
          element: <RequireAuth />,
          children: [
            { path: '/', element: <HomePage /> },
            { path: '/w/:workspaceId', element: <WorkspacePage /> },
            { path: '/b/:boardId', element: <BoardPage /> },
          ],
        },
        { path: '*', element: <NotFoundPage /> },
      ],
    },
  ],
  { basename },
);
