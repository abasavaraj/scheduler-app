import axios from 'axios';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import type { Scheduler, HistoryEntry, SchedulerFormData, AuditLogEntry, AppUser } from '../types';

const BASE_URL = import.meta.env.VITE_API_URL || '/api';

const api = axios.create({ baseURL: BASE_URL });

// Module-level token updated by AuthProvider after Amplify session loads
let _authToken: string | null = null;

export function setAuthToken(token: string | null) {
  _authToken = token;
}

// Attach Cognito JWT if available
api.interceptors.request.use((config) => {
  if (_authToken) {
    config.headers.Authorization = `Bearer ${_authToken}`;
  }
  return config;
});

// ─── API ─────────────────────────────────────────────────────────────────────

function formDataToPayload(data: SchedulerFormData): Omit<Partial<Scheduler>, 'auth'> & { auth?: Record<string, unknown> } {
  const headers: Record<string, string> = {};
  data.headers.forEach(({ key, value }) => {
    if (key) headers[key] = value;
  });

  // Build auth payload — include sensitive fields only if the user typed them
  let auth: Record<string, unknown> | undefined;
  if (data.auth.type !== 'none') {
    auth = {
      type:       data.auth.type,
      headerName: data.auth.headerName   || undefined,
      tokenUrl:   data.auth.tokenUrl     || undefined,
      scope:      data.auth.scope        || undefined,
      clientId:   data.auth.clientId     || undefined,
      username:   data.auth.username     || undefined,
      // Sensitive — only send if user filled them in (empty = keep existing in Secrets Manager)
      value:        data.auth.value        || undefined,
      password:     data.auth.password     || undefined,
      clientSecret: data.auth.clientSecret || undefined,
    };
  } else {
    auth = { type: 'none' };
  }

  return {
    name: data.name,
    description: data.description || undefined,
    cronExpression: data.cronExpression,
    targetUrl: data.targetUrl,
    httpMethod: data.httpMethod,
    headers,
    payload: data.payload || undefined,
    status: data.status,
    asyncExecution: data.asyncExecution,
    maxAsyncDurationMinutes: data.maxAsyncDurationMinutes
      ? Number(data.maxAsyncDurationMinutes)
      : undefined,
    onSuccessUrl: data.onSuccessUrl || undefined,
    onFailureUrl: data.onFailureUrl || undefined,
    lastSuccessAt: data.initialWatermark
      ? new Date(data.initialWatermark).toISOString()
      : undefined,
    auth,
  };
}

export const schedulerApi = {
  list: () => api.get<Scheduler[]>('/schedulers').then((r) => r.data),
  get: (id: string) =>
    api.get<Scheduler>(`/schedulers/${id}`).then((r) => r.data),
  create: (data: SchedulerFormData) =>
    api.post<Scheduler>('/schedulers', formDataToPayload(data)).then((r) => r.data),
  update: (id: string, data: SchedulerFormData) =>
    api.put<Scheduler>(`/schedulers/${id}`, formDataToPayload(data)).then((r) => r.data),
  delete: (id: string) => api.delete(`/schedulers/${id}`).then((r) => r.data),
  toggle: (id: string) =>
    api.post<Scheduler>(`/schedulers/${id}/toggle`).then((r) => r.data),
  history: (id: string, limit = 50) =>
    api
      .get<HistoryEntry[]>(`/schedulers/${id}/history?limit=${limit}`)
      .then((r) => r.data),
  globalHistory: (limit = 100) =>
    api.get<HistoryEntry[]>(`/history?limit=${limit}`).then((r) => r.data),
  auditLog: (id: string, limit = 100) =>
    api.get<AuditLogEntry[]>(`/schedulers/${id}/audit?limit=${limit}`).then((r) => r.data),
  users: () =>
    api.get<AppUser[]>('/users').then((r) => r.data),
  setWatermark: (id: string, date: string | null) =>
    api.post<Scheduler>(`/schedulers/${id}/watermark`, { date }).then((r) => r.data),
  trigger: (id: string, payload?: string) =>
    api.post<{ message: string; run: HistoryEntry | null }>(
      `/schedulers/${id}/trigger`,
      payload ? { payload } : undefined
    ).then((r) => r.data),
};

// ─── Query keys ───────────────────────────────────────────────────────────────
// Use distinct top-level keys to avoid React Query's fuzzy prefix-matching
// causing ['history'] cache to bleed into ['schedulerHistory', id] queries.

export const QK = {
  schedulers: ['schedulers'] as const,
  scheduler: (id: string) => ['scheduler', id] as const,
  schedulerHistory: (id: string) => ['schedulerHistory', id] as const,
  globalHistory: ['globalHistory'] as const,
  auditLog: (id: string) => ['auditLog', id] as const,
  users: ['users'] as const,
};

// ─── Hooks ───────────────────────────────────────────────────────────────────

export function useSchedulers() {
  return useQuery({
    queryKey: QK.schedulers,
    queryFn: schedulerApi.list,
    refetchInterval: 30_000,
  });
}

export function useScheduler(id: string) {
  return useQuery({
    queryKey: QK.scheduler(id),
    queryFn: () => schedulerApi.get(id),
    enabled: !!id,
  });
}

export function useCreateScheduler() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: schedulerApi.create,
    onSuccess: () => qc.invalidateQueries({ queryKey: QK.schedulers }),
  });
}

export function useUpdateScheduler(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data: SchedulerFormData) => schedulerApi.update(id, data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: QK.schedulers });
      qc.invalidateQueries({ queryKey: QK.scheduler(id) });
    },
  });
}

export function useDeleteScheduler() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: schedulerApi.delete,
    onSuccess: () => qc.invalidateQueries({ queryKey: QK.schedulers }),
  });
}

export function useToggleScheduler() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: schedulerApi.toggle,
    onSuccess: (_, id) => {
      qc.invalidateQueries({ queryKey: QK.schedulers });
      qc.invalidateQueries({ queryKey: QK.scheduler(id) });
    },
  });
}

export function useSchedulerHistory(id: string, limit = 50) {
  return useQuery({
    queryKey: QK.schedulerHistory(id),
    queryFn: () => schedulerApi.history(id, limit),
    enabled: !!id,
    // Poll every 10s while any jobs are pending, otherwise every 30s
    refetchInterval: (query) => {
      const data = query.state.data as HistoryEntry[] | undefined;
      return data?.some((e) => e.asyncStatus === 'pending') ? 10_000 : 30_000;
    },
  });
}

export function useAuditLog(id: string, limit = 100) {
  return useQuery({
    queryKey: QK.auditLog(id),
    queryFn: () => schedulerApi.auditLog(id, limit),
    enabled: !!id,
    staleTime: 15_000,
  });
}

export function useSetWatermark(schedulerId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (date: string | null) => schedulerApi.setWatermark(schedulerId, date),
    onSuccess: () => qc.invalidateQueries({ queryKey: QK.scheduler(schedulerId) }),
  });
}

export function useManualTrigger(schedulerId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload?: string) => schedulerApi.trigger(schedulerId, payload),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: QK.scheduler(schedulerId) });
      qc.invalidateQueries({ queryKey: QK.schedulerHistory(schedulerId) });
    },
  });
}

export function useUsers() {
  return useQuery({
    queryKey: QK.users,
    queryFn: schedulerApi.users,
    staleTime: 60_000,
  });
}

export function useGlobalHistory(limit = 100) {
  return useQuery({
    queryKey: QK.globalHistory,
    queryFn: () => schedulerApi.globalHistory(limit),
    // Poll every 10s while any jobs are pending, otherwise every 30s
    refetchInterval: (query) => {
      const data = query.state.data as HistoryEntry[] | undefined;
      return data?.some((e) => e.asyncStatus === 'pending') ? 10_000 : 30_000;
    },
  });
}
