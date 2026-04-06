import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus, Trash2, AlertCircle, Zap, Bell, BellOff, Droplets, Lock, ShieldCheck } from 'lucide-react';
import cronstrue from 'cronstrue';
import toast from 'react-hot-toast';
import PayloadEditor from './PayloadEditor';
import type { Scheduler, SchedulerFormData, HttpMethod, AuthType } from '../types';

// ─── Defined outside component so React doesn't remount on every render ──────

function inputCls(err?: string) {
  return `w-full rounded-md border px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500 ${
    err ? 'border-red-400 focus:ring-red-400' : 'border-gray-300'
  }`;
}

function Field({
  label,
  required,
  error,
  hint,
  children,
}: {
  label: string;
  required?: boolean;
  error?: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <label className="block text-sm font-medium text-gray-700 mb-1">
        {label} {required && <span className="text-red-500">*</span>}
      </label>
      {children}
      {hint && !error && <p className="text-xs text-gray-400 mt-1">{hint}</p>}
      {error && (
        <p className="text-xs text-red-500 mt-1 flex items-center gap-1">
          <AlertCircle className="w-3 h-3" /> {error}
        </p>
      )}
    </div>
  );
}

const HTTP_METHODS: HttpMethod[] = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];

const AUTH_TYPES: { value: AuthType; label: string }[] = [
  { value: 'none',                      label: 'None' },
  { value: 'api_key',                   label: 'API Key' },
  { value: 'bearer_token',              label: 'Bearer Token' },
  { value: 'basic_auth',                label: 'Basic Auth' },
  { value: 'oauth2_client_credentials', label: 'OAuth2 Client Credentials' },
];

const DEFAULT_AUTH = {
  type: 'none' as AuthType,
  headerName: '',
  tokenUrl: '',
  scope: '',
  clientId: '',
  username: '',
  value: '',
  password: '',
  clientSecret: '',
  replaceCredentials: false,
};

const DEFAULT_FORM: SchedulerFormData = {
  name: '',
  description: '',
  cronExpression: 'cron(0 9 * * ? *)',
  targetUrl: '',
  httpMethod: 'POST',
  headers: [{ key: 'Content-Type', value: 'application/json' }],
  payload: '{\n  "since": "{{WATERMARK}}",\n  "until": "{{NOW}}"\n}',
  status: 'active',
  asyncExecution: false,
  maxAsyncDurationMinutes: '',
  onSuccessUrl: '',
  onFailureUrl: '',
  initialWatermark: '',
  auth: DEFAULT_AUTH,
};

interface Props {
  initialData?: Scheduler;
  onSubmit: (data: SchedulerFormData) => Promise<void>;
  submitLabel?: string;
}

function safeCronLabel(cron: string): string | null {
  try {
    const inner = cron.replace(/^cron\((.+)\)$/, '$1');
    return cronstrue.toString(inner, { use24HourTimeFormat: true });
  } catch {
    return null;
  }
}

export default function SchedulerForm({
  initialData,
  onSubmit,
  submitLabel = 'Create Scheduler',
}: Props) {
  const navigate = useNavigate();

  const [form, setForm] = useState<SchedulerFormData>(() => {
    if (initialData) {
      return {
        name: initialData.name,
        description: initialData.description ?? '',
        cronExpression: initialData.cronExpression,
        targetUrl: initialData.targetUrl,
        httpMethod: initialData.httpMethod,
        headers: Object.entries(initialData.headers ?? {}).map(
          ([key, value]) => ({ key, value })
        ),
        payload: initialData.payload ?? '',
        status: initialData.status,
        asyncExecution: initialData.asyncExecution ?? false,
        maxAsyncDurationMinutes: initialData.maxAsyncDurationMinutes
          ? String(initialData.maxAsyncDurationMinutes)
          : '',
        onSuccessUrl: initialData.onSuccessUrl ?? '',
        onFailureUrl: initialData.onFailureUrl ?? '',
        auth: initialData.auth
          ? {
              type: initialData.auth.type,
              headerName: initialData.auth.headerName ?? '',
              tokenUrl:   initialData.auth.tokenUrl   ?? '',
              scope:      initialData.auth.scope       ?? '',
              clientId:   initialData.auth.clientId    ?? '',
              username:   initialData.auth.username    ?? '',
              // Sensitive fields start empty — user must click Replace to enter new ones
              value:        '',
              password:     '',
              clientSecret: '',
              replaceCredentials: false,
            }
          : DEFAULT_AUTH,
        initialWatermark: initialData.lastSuccessAt
          ? (() => {
              const d = new Date(initialData.lastSuccessAt);
              const p = (n: number) => String(n).padStart(2, '0');
              return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
            })()
          : '',
      };
    }
    return DEFAULT_FORM;
  });

  const [errors, setErrors] = useState<
    Partial<Record<keyof SchedulerFormData | 'payload_json', string>>
  >({});
  const [submitting, setSubmitting] = useState(false);
  const [watermarkEnabled, setWatermarkEnabled] = useState(
    () => !!(initialData?.lastSuccessAt)
  );

  const cronLabel = safeCronLabel(form.cronExpression);

  function validate(): boolean {
    const errs: typeof errors = {};
    if (!form.name.trim()) errs.name = 'Name is required';
    if (!form.cronExpression.trim())
      errs.cronExpression = 'Cron expression is required';
    else if (!safeCronLabel(form.cronExpression))
      errs.cronExpression = 'Invalid cron expression';
    if (!form.targetUrl.trim()) errs.targetUrl = 'Target URL is required';
    else {
      try {
        new URL(form.targetUrl);
      } catch {
        errs.targetUrl = 'Invalid URL';
      }
    }
    if (form.onSuccessUrl) {
      try {
        new URL(form.onSuccessUrl);
      } catch {
        errs.onSuccessUrl = 'Invalid URL';
      }
    }
    if (form.onFailureUrl) {
      try {
        new URL(form.onFailureUrl);
      } catch {
        errs.onFailureUrl = 'Invalid URL';
      }
    }
    if (form.payload) {
      try {
        JSON.parse(form.payload);
      } catch {
        errs.payload_json = 'Payload must be valid JSON';
      }
    }
    setErrors(errs);
    return Object.keys(errs).length === 0;
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!validate()) return;
    setSubmitting(true);
    try {
      await onSubmit(form);
      toast.success('Scheduler saved!');
      navigate('/schedulers');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save');
    } finally {
      setSubmitting(false);
    }
  }

  function set<K extends keyof SchedulerFormData>(
    key: K,
    value: SchedulerFormData[K]
  ) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  function addHeader() {
    set('headers', [...form.headers, { key: '', value: '' }]);
  }

  function removeHeader(i: number) {
    set(
      'headers',
      form.headers.filter((_, idx) => idx !== i)
    );
  }

  function updateHeader(i: number, field: 'key' | 'value', val: string) {
    set(
      'headers',
      form.headers.map((h, idx) => (idx === i ? { ...h, [field]: val } : h))
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      {/* Name & Description */}
      <div className="grid grid-cols-2 gap-4">
        <Field label="Name" required error={errors.name}>
          <input
            type="text"
            value={form.name}
            onChange={(e) => set('name', e.target.value)}
            placeholder="Daily Sales Report"
            className={inputCls(errors.name)}
          />
        </Field>
        <Field label="Description">
          <input
            type="text"
            value={form.description}
            onChange={(e) => set('description', e.target.value)}
            placeholder="Optional description"
            className={inputCls()}
          />
        </Field>
      </div>

      {/* Cron */}
      <Field
        label="Cron Expression"
        required
        error={errors.cronExpression}
      >
        <input
          type="text"
          value={form.cronExpression}
          onChange={(e) => set('cronExpression', e.target.value)}
          placeholder="cron(0 9 * * ? *)"
          className={`${inputCls(errors.cronExpression)} font-mono`}
        />
        {cronLabel && !errors.cronExpression && (
          <p className="text-xs text-sky-600 mt-1">↳ {cronLabel}</p>
        )}
      </Field>

      {/* Target URL + method */}
      <div className="grid grid-cols-3 gap-4">
        <div className="col-span-2">
          <Field label="Target URL" required error={errors.targetUrl}>
            <input
              type="url"
              value={form.targetUrl}
              onChange={(e) => set('targetUrl', e.target.value)}
              placeholder="https://api.example.com/endpoint"
              className={inputCls(errors.targetUrl)}
            />
          </Field>
        </div>
        <Field label="HTTP Method">
          <select
            value={form.httpMethod}
            onChange={(e) => set('httpMethod', e.target.value as HttpMethod)}
            className={inputCls()}
          >
            {HTTP_METHODS.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        </Field>
      </div>

      {/* Authentication */}
      <div className="border border-gray-200 rounded-lg p-4 space-y-3 bg-gray-50">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-sky-500" />
          <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide">
            Authentication
          </p>
        </div>

        <div className="grid grid-cols-2 gap-4">
          <Field label="Auth Type">
            <select
              value={form.auth.type}
              onChange={(e) =>
                set('auth', { ...DEFAULT_AUTH, type: e.target.value as AuthType })
              }
              className={inputCls()}
            >
              {AUTH_TYPES.map((a) => (
                <option key={a.value} value={a.value}>
                  {a.label}
                </option>
              ))}
            </select>
          </Field>

          {/* API Key — header name */}
          {form.auth.type === 'api_key' && (
            <Field label="Header Name" hint='Default: "X-API-Key"'>
              <input
                type="text"
                value={form.auth.headerName}
                onChange={(e) => set('auth', { ...form.auth, headerName: e.target.value })}
                placeholder="X-API-Key"
                className={inputCls()}
              />
            </Field>
          )}
        </div>

        {/* Sensitive credential fields */}
        {form.auth.type !== 'none' && (() => {
          // Are there credentials already saved on the server?
          const savedCreds = initialData?.auth?.hasCredentials && !form.auth.replaceCredentials;

          if (savedCreds) {
            return (
              <div className="flex items-center gap-3 text-sm text-gray-600 bg-white border border-gray-200 rounded-md px-3 py-2">
                <Lock className="w-4 h-4 text-gray-400 shrink-0" />
                <span>Credentials saved</span>
                <button
                  type="button"
                  onClick={() => set('auth', { ...form.auth, replaceCredentials: true })}
                  className="ml-auto text-xs text-sky-600 hover:text-sky-700 font-medium"
                >
                  Replace
                </button>
              </div>
            );
          }

          return (
            <div className="space-y-3">
              {/* API Key value */}
              {form.auth.type === 'api_key' && (
                <Field label="API Key Value">
                  <input
                    type="password"
                    value={form.auth.value}
                    onChange={(e) => set('auth', { ...form.auth, value: e.target.value })}
                    placeholder="Enter API key"
                    className={inputCls()}
                    autoComplete="new-password"
                  />
                </Field>
              )}

              {/* Bearer Token */}
              {form.auth.type === 'bearer_token' && (
                <Field label="Bearer Token">
                  <input
                    type="password"
                    value={form.auth.value}
                    onChange={(e) => set('auth', { ...form.auth, value: e.target.value })}
                    placeholder="Enter token"
                    className={inputCls()}
                    autoComplete="new-password"
                  />
                </Field>
              )}

              {/* Basic Auth */}
              {form.auth.type === 'basic_auth' && (
                <div className="grid grid-cols-2 gap-4">
                  <Field label="Username">
                    <input
                      type="text"
                      value={form.auth.username}
                      onChange={(e) => set('auth', { ...form.auth, username: e.target.value })}
                      placeholder="username"
                      className={inputCls()}
                    />
                  </Field>
                  <Field label="Password">
                    <input
                      type="password"
                      value={form.auth.password}
                      onChange={(e) => set('auth', { ...form.auth, password: e.target.value })}
                      placeholder="password"
                      className={inputCls()}
                      autoComplete="new-password"
                    />
                  </Field>
                </div>
              )}

              {/* OAuth2 Client Credentials */}
              {form.auth.type === 'oauth2_client_credentials' && (
                <div className="space-y-3">
                  <Field label="Token URL" required>
                    <input
                      type="url"
                      value={form.auth.tokenUrl}
                      onChange={(e) => set('auth', { ...form.auth, tokenUrl: e.target.value })}
                      placeholder="https://auth.example.com/oauth/token"
                      className={inputCls()}
                    />
                  </Field>
                  <div className="grid grid-cols-2 gap-4">
                    <Field label="Client ID" required>
                      <input
                        type="text"
                        value={form.auth.clientId}
                        onChange={(e) => set('auth', { ...form.auth, clientId: e.target.value })}
                        placeholder="client-id"
                        className={inputCls()}
                      />
                    </Field>
                    <Field label="Client Secret" required>
                      <input
                        type="password"
                        value={form.auth.clientSecret}
                        onChange={(e) => set('auth', { ...form.auth, clientSecret: e.target.value })}
                        placeholder="client-secret"
                        className={inputCls()}
                        autoComplete="new-password"
                      />
                    </Field>
                  </div>
                  <Field label="Scope" hint="Space-separated (optional)">
                    <input
                      type="text"
                      value={form.auth.scope}
                      onChange={(e) => set('auth', { ...form.auth, scope: e.target.value })}
                      placeholder="read:all write:events"
                      className={inputCls()}
                    />
                  </Field>
                </div>
              )}
            </div>
          );
        })()}
      </div>

      {/* Headers */}
      <div>
        <div className="flex items-center justify-between mb-1">
          <label className="block text-sm font-medium text-gray-700">
            Headers
          </label>
          <button
            type="button"
            onClick={addHeader}
            className="text-xs text-sky-600 hover:text-sky-700 flex items-center gap-1"
          >
            <Plus className="w-3 h-3" /> Add header
          </button>
        </div>
        <div className="space-y-2">
          {form.headers.map((h, i) => (
            <div key={i} className="flex gap-2">
              <input
                type="text"
                value={h.key}
                onChange={(e) => updateHeader(i, 'key', e.target.value)}
                placeholder="Header name"
                className="flex-1 rounded-md border border-gray-300 px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
              <input
                type="text"
                value={h.value}
                onChange={(e) => updateHeader(i, 'value', e.target.value)}
                placeholder="Value"
                className="flex-1 rounded-md border border-gray-300 px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
              <button
                type="button"
                onClick={() => removeHeader(i)}
                className="p-1.5 text-gray-400 hover:text-red-500 transition-colors"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* Payload */}
      <div>
        <label className="block text-sm font-medium text-gray-700 mb-1">
          JSON Payload{' '}
          <span className="text-xs text-gray-400 font-normal">
            (supports date variables)
          </span>
        </label>
        <PayloadEditor
          value={form.payload}
          onChange={(v) => set('payload', v)}
          error={errors.payload_json}
          watermarkDate={form.initialWatermark || null}
        />
      </div>

      {/* Execution options */}
      <div className="border border-gray-200 rounded-lg p-4 space-y-4 bg-gray-50">
        <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide">
          Execution Options
        </p>

        {/* Async mode */}
        <label className="flex items-start gap-3 cursor-pointer group">
          <div className="mt-0.5">
            <input
              type="checkbox"
              checked={form.asyncExecution}
              onChange={(e) => {
                set('asyncExecution', e.target.checked);
                if (!e.target.checked) set('maxAsyncDurationMinutes', '');
              }}
              className="accent-purple-600 w-4 h-4"
            />
          </div>
          <div className="flex-1">
            <div className="flex items-center gap-1.5 text-sm font-medium text-gray-700">
              <Zap className="w-4 h-4 text-purple-500" />
              Async Execution
            </div>
            <p className="text-xs text-gray-400 mt-0.5">
              Fire the HTTP call without waiting for a response. The process
              calls back when done — history tracks the full lifecycle.
            </p>

            {form.asyncExecution && (
              <div className="mt-3 flex items-center gap-3">
                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1">
                    Max job duration{' '}
                    <span className="text-gray-400 font-normal">(minutes)</span>
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      min="1"
                      max="1440"
                      value={form.maxAsyncDurationMinutes}
                      onChange={(e) => set('maxAsyncDurationMinutes', e.target.value)}
                      placeholder="60"
                      className="w-24 rounded-md border border-gray-300 px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-purple-500"
                    />
                    <span className="text-xs text-gray-400">
                      {form.maxAsyncDurationMinutes
                        ? `If no callback within ${form.maxAsyncDurationMinutes} min → job marked timed out`
                        : 'Default: 60 min — if no callback, job is marked timed out'}
                    </span>
                  </div>
                </div>
              </div>
            )}
          </div>
        </label>

        {/* On-success callback */}
        <div>
          <label className="flex items-center gap-1.5 text-sm font-medium text-gray-700 mb-1">
            <Bell className="w-4 h-4 text-green-500" />
            On-Success Callback URL
            <span className="text-xs font-normal text-gray-400">(optional)</span>
          </label>
          <input
            type="url"
            value={form.onSuccessUrl}
            onChange={(e) => set('onSuccessUrl', e.target.value)}
            placeholder="https://hooks.slack.com/services/…"
            className={inputCls(errors.onSuccessUrl)}
          />
          {errors.onSuccessUrl && (
            <p className="text-xs text-red-500 mt-1 flex items-center gap-1">
              <AlertCircle className="w-3 h-3" /> {errors.onSuccessUrl}
            </p>
          )}
          <p className="text-xs text-gray-400 mt-1">
            After each successful execution, a POST is sent here with the run
            result (schedulerId, runId, triggeredAt, durationMs, triggerSource).
          </p>
        </div>

        {/* On-failure callback */}
        <div>
          <label className="flex items-center gap-1.5 text-sm font-medium text-gray-700 mb-1">
            <BellOff className="w-4 h-4 text-red-400" />
            On-Failure Callback URL
            <span className="text-xs font-normal text-gray-400">(optional)</span>
          </label>
          <input
            type="url"
            value={form.onFailureUrl}
            onChange={(e) => set('onFailureUrl', e.target.value)}
            placeholder="https://hooks.slack.com/services/…"
            className={inputCls(errors.onFailureUrl)}
          />
          {errors.onFailureUrl && (
            <p className="text-xs text-red-500 mt-1 flex items-center gap-1">
              <AlertCircle className="w-3 h-3" /> {errors.onFailureUrl}
            </p>
          )}
          <p className="text-xs text-gray-400 mt-1">
            After any failed run (non-2xx, timeout, or async failure), a POST is
            sent here with the error details (schedulerId, runId, errorMessage,
            responseStatus, triggerSource). Ideal for Slack or PagerDuty alerts.
          </p>
        </div>

        {/* Watermark */}
        <label className="flex items-start gap-3 cursor-pointer group">
          <div className="mt-0.5">
            <input
              type="checkbox"
              checked={watermarkEnabled}
              onChange={(e) => {
                setWatermarkEnabled(e.target.checked);
                if (!e.target.checked) set('initialWatermark', '');
              }}
              className="accent-indigo-600 w-4 h-4"
            />
          </div>
          <div>
            <div className="flex items-center gap-1.5 text-sm font-medium text-gray-700">
              <Droplets className="w-4 h-4 text-indigo-500" />
              Watermark Tracking
            </div>
            <p className="text-xs text-gray-400 mt-0.5">
              Tracks the last successfully processed date. Use{' '}
              <code className="font-mono bg-white border border-gray-200 px-1 rounded text-indigo-600">
                {'{{WATERMARK}}'}
              </code>{' '}
              in your payload — it advances automatically after each successful run.
              Ideal for incremental API integrations (e.g. Stripe → NetSuite).
            </p>
          </div>
        </label>

        {watermarkEnabled && (
          <div className="ml-7 space-y-1">
            <label className="block text-xs font-medium text-gray-600">
              {initialData?.lastSuccessAt ? 'Watermark datetime' : 'Initial watermark datetime'}{' '}
              <span className="text-gray-400 font-normal">(optional — defaults to yesterday midnight UTC)</span>
            </label>
            <input
              type="datetime-local"
              value={form.initialWatermark}
              onChange={(e) => set('initialWatermark', e.target.value)}
              className="rounded-md border border-gray-300 px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
            <p className="text-xs text-gray-400">
              The first run will use this as{' '}
              <code className="font-mono bg-white border border-gray-200 px-1 rounded">
                {'{{WATERMARK}}'}
              </code>{' '}(your local time, stored as UTC).
              Leave blank to default to yesterday midnight UTC.
            </p>
          </div>
        )}
      </div>

      {/* Status */}
      <div className="flex items-center gap-3">
        <label className="text-sm font-medium text-gray-700">Status</label>
        <div className="flex items-center gap-4">
          {(['active', 'inactive'] as const).map((s) => (
            <label key={s} className="flex items-center gap-2 cursor-pointer">
              <input
                type="radio"
                name="status"
                value={s}
                checked={form.status === s}
                onChange={() => set('status', s)}
                className="accent-sky-600"
              />
              <span className="text-sm text-gray-700 capitalize">{s}</span>
            </label>
          ))}
        </div>
      </div>

      {/* Actions */}
      <div className="flex items-center gap-3 pt-2 border-t border-gray-200">
        <button
          type="submit"
          disabled={submitting}
          className="px-5 py-2 bg-sky-600 hover:bg-sky-700 text-white text-sm font-medium rounded-md transition-colors disabled:opacity-60"
        >
          {submitting ? 'Saving…' : submitLabel}
        </button>
        <button
          type="button"
          onClick={() => navigate(-1)}
          className="px-5 py-2 border border-gray-300 text-gray-700 text-sm font-medium rounded-md hover:bg-gray-50 transition-colors"
        >
          Cancel
        </button>
      </div>
    </form>
  );
}
