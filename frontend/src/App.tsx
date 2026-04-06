import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Amplify } from 'aws-amplify';

import Layout from './components/Layout';
import DashboardPage from './pages/DashboardPage';
import SchedulersPage from './pages/SchedulersPage';
import CreateSchedulerPage from './pages/CreateSchedulerPage';
import EditSchedulerPage from './pages/EditSchedulerPage';
import SchedulerDetailPage from './pages/SchedulerDetailPage';
import HistoryPage from './pages/HistoryPage';
import UsersPage from './pages/UsersPage';
import { AuthProvider } from './auth/AuthProvider';

// Skip Cognito when running locally (VITE_AUTH_BYPASS=true in .env.local)
const authBypass = import.meta.env.VITE_AUTH_BYPASS === 'true';

if (!authBypass) {
  const userPoolId = import.meta.env.VITE_COGNITO_USER_POOL_ID as string | undefined;
  const userPoolClientId = import.meta.env.VITE_COGNITO_CLIENT_ID as string | undefined;
  if (userPoolId && userPoolClientId) {
    Amplify.configure({
      Auth: {
        Cognito: {
          userPoolId,
          userPoolClientId,
        },
      },
    });
  }
}

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 10_000,
      retry: 1,
    },
  },
});

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider bypass={authBypass}>
        <BrowserRouter>
          <Routes>
            <Route path="/" element={<Layout />}>
              <Route index element={<DashboardPage />} />
              <Route path="schedulers" element={<SchedulersPage />} />
              <Route path="schedulers/new" element={<CreateSchedulerPage />} />
              <Route path="schedulers/:id" element={<SchedulerDetailPage />} />
              <Route path="schedulers/:id/edit" element={<EditSchedulerPage />} />
              <Route path="history" element={<HistoryPage />} />
              <Route path="users" element={<UsersPage />} />
            </Route>
          </Routes>
        </BrowserRouter>
      </AuthProvider>
    </QueryClientProvider>
  );
}
