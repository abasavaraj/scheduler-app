import { useState } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { Edit, Trash2, ToggleLeft, ToggleRight, ArrowLeft, Zap, Bell, BellOff, History, ClipboardList, Droplets, RotateCcw, Play } from 'lucide-react';
import { format } from 'date-fns';
import cronstrue from 'cronstrue';
import toast from 'react-hot-toast';
import {
  useScheduler,
  useSchedulerHistory,
  useAuditLog,
  useToggleScheduler,
  useDeleteScheduler,
  useSetWatermark,
  useManualTrigger,
} from '../api/client';
import { usePermissions } from '../auth/usePermissions';
import StatusBadge from '../components/StatusBadge';
import HistoryTable from '../components/HistoryTable';
import AuditLogTable from '../components/AuditLogTable';

function safeCronLabel(cron: string): string {
  try {
    const inner = cron.replace(/^cron\((.+)\)$/, '$1');
    return cronstrue.toString(inner, { use24HourTimeFormat: true });
  } catch {
    return cron;
  }
}

export default function SchedulerDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();

  const [tab, setTab] = useState<'history' | 'audit'>('history');

  const { data: scheduler, isLoading } = useScheduler(id!);
  const { data: history = [], isLoading: loadingH } = useSchedulerHistory(id!, 50);
  const { data: auditLog = [], isLoading: loadingA } = useAuditLog(id!);
  const toggle = useToggleScheduler();
  const remove = useDeleteScheduler();
  const setWatermark = useSetWatermark(id!);
  const manualTrigger = useManualTrigger(id!);
  const { canWrite, canDelete, canTrigger } = usePermissions();

  const [watermarkInput, setWatermarkInput] = useState('');
  const [showWatermarkReset, setShowWatermarkReset] = useState(false);
  const [showTriggerModal, setShowTriggerModal] = useState(false);
  const [triggerPayload, setTriggerPayload] = useState('');

  if (isLoading) {
    return <div className="p-6 text-sm text-gray-400">Loading…</div>;
  }

  if (!scheduler) {
    return <div className="p-6 text-sm text-red-500">Scheduler not found.</div>;
  }

  function handleToggle() {
    toggle.mutate(id!, {
      onSuccess: (s) =>
        toast.success(
          `Scheduler ${s.status === 'active' ? 'enabled' : 'disabled'}`
        ),
      onError: () => toast.error('Failed to toggle'),
    });
  }

  function handleDelete() {
    if (!window.confirm('Delete this scheduler?')) return;
    remove.mutate(id!, {
      onSuccess: () => {
        toast.success('Scheduler deleted');
        navigate('/schedulers');
      },
      onError: () => toast.error('Failed to delete'),
    });
  }

  function handleTrigger(payloadOverride?: string) {
    manualTrigger.mutate(payloadOverride || undefined, {
      onSuccess: ({ run }) => {
        const runLabel = run ? ` · run ${run.id.slice(0, 8).toUpperCase()}` : '';
        toast.success(`Triggered successfully${runLabel}`);
        setShowTriggerModal(false);
      },
      onError: () => toast.error('Failed to trigger scheduler'),
    });
  }

  function handleSaveWatermark() {
    // Convert datetime-local value (local time) to ISO string (UTC)
    const isoValue = watermarkInput ? new Date(watermarkInput).toISOString() : null;
    setWatermark.mutate(isoValue, {
      onSuccess: () => {
        toast.success('Watermark updated');
        setShowWatermarkReset(false);
      },
      onError: () => toast.error('Failed to update watermark'),
    });
  }

  function handleClearWatermark() {
    setWatermark.mutate(null, {
      onSuccess: () => {
        toast.success('Watermark cleared — next run will default to yesterday');
        setShowWatermarkReset(false);
      },
      onError: () => toast.error('Failed to clear watermark'),
    });
  }

  // Default watermark: yesterday midnight UTC
  const defaultWatermark = new Date(Date.now() - 86_400_000);
  defaultWatermark.setUTCHours(0, 0, 0, 0);
  const nextWatermark = scheduler.lastSuccessAt ?? defaultWatermark.toISOString();

  /** Convert a UTC ISO string to the value format required by <input type="datetime-local"> */
  function isoToDatetimeLocal(iso: string): string {
    const d = new Date(iso);
    const p = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
  }

  return (
    <div className="p-6 max-w-5xl mx-auto space-y-6">
      <Link
        to="/schedulers"
        className="inline-flex items-center gap-1.5 text-sm text-gray-500 hover:text-gray-700"
      >
        <ArrowLeft className="w-4 h-4" /> Back
      </Link>

      {/* Header card */}
      <div className="bg-white rounded-xl border border-gray-200 p-6">
        <div className="flex items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-3 mb-1">
              <h1 className="text-lg font-semibold text-gray-900">
                {scheduler.name}
              </h1>
              <StatusBadge status={scheduler.status} />
            </div>
            {scheduler.description && (
              <p className="text-sm text-gray-500">{scheduler.description}</p>
            )}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {canTrigger && (
              <button
                onClick={() => {
                  setTriggerPayload(scheduler.payload ?? '');
                  setShowTriggerModal(true);
                }}
                disabled={manualTrigger.isPending}
                title="Trigger now (admin)"
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-sm font-medium transition-colors disabled:opacity-50"
              >
                <Play className="w-3.5 h-3.5" />
                {manualTrigger.isPending ? 'Running…' : 'Trigger Now'}
              </button>
            )}
            {canWrite && (
              <button
                onClick={handleToggle}
                title={scheduler.status === 'active' ? 'Disable' : 'Enable'}
                className="p-2 rounded-md border border-gray-200 hover:bg-gray-50 text-gray-500 hover:text-gray-700 transition-colors"
              >
                {scheduler.status === 'active' ? (
                  <ToggleRight className="w-4 h-4 text-green-500" />
                ) : (
                  <ToggleLeft className="w-4 h-4" />
                )}
              </button>
            )}
            {canWrite && (
              <Link
                to={`/schedulers/${id}/edit`}
                className="p-2 rounded-md border border-gray-200 hover:bg-sky-50 text-gray-500 hover:text-sky-600 transition-colors"
              >
                <Edit className="w-4 h-4" />
              </Link>
            )}
            {canDelete && (
              <button
                onClick={handleDelete}
                className="p-2 rounded-md border border-gray-200 hover:bg-red-50 text-gray-500 hover:text-red-500 transition-colors"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        <dl className="mt-5 grid grid-cols-2 gap-x-8 gap-y-3 text-sm">
          <div>
            <dt className="text-xs text-gray-400 uppercase tracking-wide">Schedule</dt>
            <dd className="mt-0.5 text-gray-900 font-mono text-xs bg-gray-100 px-2 py-1 rounded inline-block">
              {scheduler.cronExpression}
            </dd>
            <p className="text-xs text-gray-500 mt-0.5">
              {safeCronLabel(scheduler.cronExpression)}
            </p>
          </div>
          <div>
            <dt className="text-xs text-gray-400 uppercase tracking-wide">
              Target
            </dt>
            <dd className="mt-0.5 text-sky-600 font-mono text-xs break-all">
              <span className="text-gray-500 mr-1">{scheduler.httpMethod}</span>
              {scheduler.targetUrl}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-gray-400 uppercase tracking-wide">Created</dt>
            <dd className="mt-0.5 text-gray-700">
              {format(new Date(scheduler.createdAt), 'MMM d, yyyy HH:mm')}
              {scheduler.createdBy && (
                <span className="ml-1.5 text-xs text-gray-400">by {scheduler.createdBy}</span>
              )}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-gray-400 uppercase tracking-wide">Updated</dt>
            <dd className="mt-0.5 text-gray-700">
              {format(new Date(scheduler.updatedAt), 'MMM d, yyyy HH:mm')}
              {scheduler.updatedBy && (
                <span className="ml-1.5 text-xs text-gray-400">by {scheduler.updatedBy}</span>
              )}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-gray-400 uppercase tracking-wide">Last Success</dt>
            <dd className="mt-0.5 text-gray-700">
              {scheduler.lastSuccessAt
                ? format(new Date(scheduler.lastSuccessAt), 'MMM d, yyyy HH:mm:ss')
                : <span className="text-gray-300">Never</span>}
            </dd>
          </div>
          {(scheduler.asyncExecution || scheduler.onSuccessUrl || scheduler.onFailureUrl) && (
            <div className="col-span-2 flex items-center flex-wrap gap-2">
              {scheduler.asyncExecution && (
                <span className="flex items-center gap-1 text-xs text-purple-600 bg-purple-50 px-2 py-1 rounded-full">
                  <Zap className="w-3 h-3" /> Async
                  {scheduler.maxAsyncDurationMinutes
                    ? ` · ${scheduler.maxAsyncDurationMinutes}m timeout`
                    : ' · 60m timeout'}
                </span>
              )}
              {scheduler.onSuccessUrl && (
                <span className="flex items-center gap-1 text-xs text-green-600 bg-green-50 px-2 py-1 rounded-full truncate max-w-xs" title={scheduler.onSuccessUrl}>
                  <Bell className="w-3 h-3 shrink-0" /> {scheduler.onSuccessUrl}
                </span>
              )}
              {scheduler.onFailureUrl && (
                <span className="flex items-center gap-1 text-xs text-red-500 bg-red-50 px-2 py-1 rounded-full truncate max-w-xs" title={scheduler.onFailureUrl}>
                  <BellOff className="w-3 h-3 shrink-0" /> {scheduler.onFailureUrl}
                </span>
              )}
            </div>
          )}
          {scheduler.headers && Object.keys(scheduler.headers).length > 0 && (
            <div className="col-span-2">
              <dt className="text-xs text-gray-400 uppercase tracking-wide mb-1">
                Headers
              </dt>
              <dd className="space-y-0.5">
                {Object.entries(scheduler.headers).map(([k, v]) => (
                  <div key={k} className="text-xs font-mono text-gray-700">
                    <span className="text-gray-400">{k}:</span> {v}
                  </div>
                ))}
              </dd>
            </div>
          )}
          {scheduler.payload && (
            <div className="col-span-2">
              <dt className="text-xs text-gray-400 uppercase tracking-wide mb-1">
                Payload Template
              </dt>
              <dd>
                <pre className="text-xs bg-gray-50 border border-gray-200 rounded-md p-3 overflow-x-auto text-gray-700 whitespace-pre-wrap">
                  {scheduler.payload}
                </pre>
              </dd>
            </div>
          )}
        </dl>
      </div>

      {/* Watermark card */}
      <div className="bg-white rounded-xl border border-gray-200 p-6">
        <div className="flex items-start justify-between gap-4 mb-4">
          <div className="flex items-center gap-2">
            <Droplets className="w-4 h-4 text-indigo-500" />
            <h2 className="text-sm font-semibold text-gray-700">Watermark</h2>
            <span className="text-xs text-gray-400">
              — incremental checkpoint used as{' '}
              <code className="font-mono bg-gray-100 px-1 py-0.5 rounded text-indigo-600 text-[11px]">
                {'{{WATERMARK}}'}
              </code>{' '}
              in payload
            </span>
          </div>
          {canWrite && !showWatermarkReset && (
            <button
              onClick={() => {
                setShowWatermarkReset(true);
                setWatermarkInput(
                  scheduler.lastSuccessAt ? isoToDatetimeLocal(scheduler.lastSuccessAt) : ''
                );
              }}
              className="flex items-center gap-1.5 text-xs text-indigo-600 hover:text-indigo-700 border border-indigo-200 hover:bg-indigo-50 px-2.5 py-1.5 rounded-md transition-colors shrink-0"
            >
              <RotateCcw className="w-3 h-3" /> Reset
            </button>
          )}
        </div>

        <div className="flex items-start gap-10">
          <div>
            <p className="text-xs text-gray-400 uppercase tracking-wide mb-0.5">
              Current value
            </p>
            {scheduler.lastSuccessAt ? (
              <>
                <p className="text-sm font-semibold text-indigo-700 font-mono text-[11px]">
                  {scheduler.lastSuccessAt}
                </p>
                <p className="text-xs text-gray-400 mt-0.5">
                  {format(new Date(scheduler.lastSuccessAt), 'MMM d, yyyy HH:mm:ss')}
                </p>
              </>
            ) : (
              <p className="text-sm text-gray-400">
                Not set —{' '}
                <span className="font-mono text-xs">{'{{WATERMARK}}'}</span>{' '}
                defaults to yesterday midnight UTC
              </p>
            )}
          </div>
          <div>
            <p className="text-xs text-gray-400 uppercase tracking-wide mb-0.5">
              Next run will use
            </p>
            <p className="text-indigo-600 font-mono font-semibold text-[11px]">
              {nextWatermark}
            </p>
            {!scheduler.lastSuccessAt && (
              <p className="text-xs text-gray-400 mt-0.5">default: yesterday 00:00 UTC</p>
            )}
          </div>
        </div>

        {showWatermarkReset && (
          <div className="mt-4 pt-4 border-t border-gray-100">
            <p className="text-xs font-medium text-gray-600 mb-2">
              Set watermark to a specific date
            </p>
            <div className="flex items-center gap-3 flex-wrap">
              <div>
                <input
                  type="datetime-local"
                  value={watermarkInput}
                  onChange={(e) => setWatermarkInput(e.target.value)}
                  className="rounded-md border border-gray-300 px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
                <p className="text-[10px] text-gray-400 mt-0.5">Your local time — stored as UTC</p>
              </div>
              <button
                onClick={handleSaveWatermark}
                disabled={!watermarkInput || setWatermark.isPending}
                className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white text-sm rounded-md transition-colors disabled:opacity-50"
              >
                {setWatermark.isPending ? 'Saving…' : 'Save'}
              </button>
              <button
                onClick={handleClearWatermark}
                disabled={setWatermark.isPending}
                className="px-3 py-1.5 border border-gray-300 text-gray-600 text-sm rounded-md hover:bg-gray-50 transition-colors disabled:opacity-50"
              >
                Clear (use yesterday)
              </button>
              <button
                onClick={() => setShowWatermarkReset(false)}
                className="text-sm text-gray-400 hover:text-gray-600"
              >
                Cancel
              </button>
            </div>
            <p className="text-xs text-gray-400 mt-2">
              Tip: Set to a past date to reprocess events from that date forward. The
              watermark auto-advances after each successful run.
            </p>
          </div>
        )}
      </div>

      {/* Tabbed: History + Audit Log */}
      <div className="bg-white rounded-xl border border-gray-200">
        {/* Tab bar */}
        <div className="flex border-b border-gray-200 px-6 pt-4 gap-1">
          <button
            onClick={() => setTab('history')}
            className={[
              'flex items-center gap-1.5 px-3 py-2 text-sm font-medium rounded-t-md -mb-px border-b-2 transition-colors',
              tab === 'history'
                ? 'border-sky-500 text-sky-700'
                : 'border-transparent text-gray-500 hover:text-gray-700',
            ].join(' ')}
          >
            <History className="w-3.5 h-3.5" />
            Execution History
          </button>
          <button
            onClick={() => setTab('audit')}
            className={[
              'flex items-center gap-1.5 px-3 py-2 text-sm font-medium rounded-t-md -mb-px border-b-2 transition-colors',
              tab === 'audit'
                ? 'border-sky-500 text-sky-700'
                : 'border-transparent text-gray-500 hover:text-gray-700',
            ].join(' ')}
          >
            <ClipboardList className="w-3.5 h-3.5" />
            Audit Log
            {auditLog.length > 0 && (
              <span className="ml-1 text-xs bg-gray-100 text-gray-500 px-1.5 py-0.5 rounded-full">
                {auditLog.length}
              </span>
            )}
          </button>
        </div>

        <div className="p-6">
          {tab === 'history' && (
            <HistoryTable entries={history} loading={loadingH} />
          )}
          {tab === 'audit' && (
            <AuditLogTable entries={auditLog} loading={loadingA} />
          )}
        </div>
      </div>

      {/* ── Manual Trigger Modal ─────────────────────────────────────── */}
      {showTriggerModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40"
          onClick={(e) => e.target === e.currentTarget && setShowTriggerModal(false)}
        >
          <div className="bg-white rounded-xl shadow-xl w-full max-w-lg flex flex-col">
            <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200">
              <div>
                <div className="flex items-center gap-2">
                  <Play className="w-4 h-4 text-emerald-600" />
                  <h2 className="text-sm font-semibold text-gray-800">Trigger Now</h2>
                </div>
                <p className="text-xs text-gray-400 mt-0.5">
                  Edit the payload before firing. Date variables like{' '}
                  <code className="font-mono bg-gray-100 px-1 rounded">{'{{WATERMARK}}'}</code>{' '}
                  will still be resolved at runtime.
                </p>
              </div>
              <button
                onClick={() => setShowTriggerModal(false)}
                className="p-1.5 rounded-md hover:bg-gray-100 text-gray-400 hover:text-gray-700 transition-colors"
              >
                ✕
              </button>
            </div>

            <div className="px-6 py-4 space-y-3">
              <label className="block text-xs font-medium text-gray-600 uppercase tracking-wide">
                Payload (JSON)
              </label>
              <textarea
                value={triggerPayload}
                onChange={(e) => setTriggerPayload(e.target.value)}
                rows={10}
                className="w-full rounded-md border border-gray-300 px-3 py-2 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-emerald-500 resize-y"
                placeholder='{"key": "value"}'
                spellCheck={false}
              />
              {triggerPayload && (() => {
                try { JSON.parse(triggerPayload); return null; }
                catch { return <p className="text-xs text-red-500">Invalid JSON</p>; }
              })()}
              <p className="text-xs text-gray-400">
                Leave blank to use the scheduler's stored payload template unchanged.
              </p>
            </div>

            <div className="px-6 py-3 border-t border-gray-200 flex items-center justify-end gap-3">
              <button
                onClick={() => setShowTriggerModal(false)}
                className="px-4 py-2 text-sm text-gray-600 border border-gray-300 rounded-md hover:bg-gray-50 transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={() => handleTrigger(triggerPayload || undefined)}
                disabled={manualTrigger.isPending || (() => {
                  if (!triggerPayload) return false;
                  try { JSON.parse(triggerPayload); return false; } catch { return true; }
                })()}
                className="flex items-center gap-1.5 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-medium rounded-md transition-colors disabled:opacity-50"
              >
                <Play className="w-3.5 h-3.5" />
                {manualTrigger.isPending ? 'Running…' : 'Run Now'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
