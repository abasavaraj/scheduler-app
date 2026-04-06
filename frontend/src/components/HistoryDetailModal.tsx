import { format } from 'date-fns';
import { X, CheckCircle, XCircle, Clock, Zap, Copy, Hourglass, Play, CalendarClock, ExternalLink } from 'lucide-react';
import { clsx } from 'clsx';
import { Link } from 'react-router-dom';
import cronstrue from 'cronstrue';
import toast from 'react-hot-toast';
import type { HistoryEntry } from '../types';
import { useScheduler } from '../api/client';

function safeCronLabel(cron: string): string {
  try {
    const inner = cron.replace(/^cron\((.+)\)$/, '$1');
    return cronstrue.toString(inner, { use24HourTimeFormat: true });
  } catch {
    return cron;
  }
}

interface Props {
  entry: HistoryEntry;
  onClose: () => void;
}

function CopyButton({ text }: { text: string }) {
  function copy() {
    navigator.clipboard.writeText(text).then(() => toast.success('Copied!'));
  }
  return (
    <button
      onClick={copy}
      className="p-1 rounded hover:bg-gray-100 text-gray-400 hover:text-gray-600 transition-colors"
      title="Copy to clipboard"
    >
      <Copy className="w-3.5 h-3.5" />
    </button>
  );
}

function CodeBlock({
  label,
  content,
  language = 'json',
}: {
  label: string;
  content: string;
  language?: string;
}) {
  // Pretty-print JSON if possible
  let display = content;
  if (language === 'json') {
    try {
      display = JSON.stringify(JSON.parse(content), null, 2);
    } catch {
      display = content;
    }
  }

  return (
    <div>
      <div className="flex items-center justify-between mb-1">
        <span className="text-xs font-medium text-gray-500 uppercase tracking-wide">
          {label}
        </span>
        <CopyButton text={display} />
      </div>
      <pre className="text-xs bg-gray-50 border border-gray-200 rounded-md p-3 overflow-auto max-h-60 text-gray-700 whitespace-pre-wrap break-words font-mono leading-relaxed">
        {display}
      </pre>
    </div>
  );
}

export default function HistoryDetailModal({ entry, onClose }: Props) {
  const runId = entry.id.toUpperCase();
  const { data: scheduler } = useScheduler(entry.schedulerId);

  return (
    // Backdrop
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="bg-white rounded-xl shadow-xl w-full max-w-2xl max-h-[90vh] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200 shrink-0">
          <div className="min-w-0 flex-1">
            {/* Scheduler info */}
            <div className="flex items-center gap-2 mb-2">
              <Link
                to={`/schedulers/${entry.schedulerId}`}
                onClick={onClose}
                className="text-sm font-semibold text-gray-900 hover:text-sky-600 transition-colors flex items-center gap-1 truncate"
              >
                {scheduler?.name ?? entry.schedulerName ?? entry.schedulerId.slice(0, 8) + '…'}
                <ExternalLink className="w-3 h-3 shrink-0 text-gray-400" />
              </Link>
              {scheduler && (
                <span className={clsx(
                  'text-[10px] font-medium px-1.5 py-0.5 rounded-full shrink-0',
                  scheduler.status === 'active'
                    ? 'bg-green-100 text-green-700'
                    : 'bg-gray-100 text-gray-500'
                )}>
                  {scheduler.status}
                </span>
              )}
            </div>
            {scheduler && (
              <div className="flex items-center gap-3 text-xs text-gray-500 mb-2 flex-wrap">
                <span className="font-mono bg-gray-100 px-1.5 py-0.5 rounded text-gray-600">
                  {scheduler.cronExpression}
                </span>
                <span className="text-gray-400">{safeCronLabel(scheduler.cronExpression)}</span>
              </div>
            )}
            {scheduler && (
              <p className="text-xs text-gray-500 font-mono truncate">
                <span className="text-gray-400 mr-1">{scheduler.httpMethod}</span>
                {scheduler.targetUrl}
              </p>
            )}
            {/* Run ID + status badges */}
            <div className="flex items-center gap-2 mt-2">
              <span className="font-mono text-xs font-semibold text-gray-700 bg-gray-100 px-2 py-0.5 rounded border border-gray-200">
                {runId.slice(0, 8)}
              </span>
              {entry.async && (
                <span className="flex items-center gap-1 text-xs text-purple-600 bg-purple-50 px-2 py-0.5 rounded-full">
                  <Zap className="w-3 h-3" /> Async
                </span>
              )}
              {entry.asyncStatus === 'pending' ? (
                <span className="flex items-center gap-1 text-xs text-amber-500 font-medium">
                  <Hourglass className="w-3.5 h-3.5" /> Pending
                </span>
              ) : entry.asyncStatus === 'completed' || entry.success ? (
                <span className="flex items-center gap-1 text-xs text-green-600 font-medium">
                  <CheckCircle className="w-3.5 h-3.5" />
                  {entry.asyncStatus === 'completed' ? 'Completed' : 'Success'}
                </span>
              ) : (
                <span className="flex items-center gap-1 text-xs text-red-500 font-medium">
                  <XCircle className="w-3.5 h-3.5" /> Failed
                </span>
              )}
            </div>
            <p className="text-xs text-gray-400 mt-1">
              {format(new Date(entry.triggeredAt), 'MMM d, yyyy — HH:mm:ss')}
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-md hover:bg-gray-100 text-gray-400 hover:text-gray-700 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body — scrollable */}
        <div className="overflow-y-auto px-6 py-4 space-y-5 flex-1">
          {/* Meta row */}
          <div className="grid grid-cols-4 gap-4 text-sm">
            <div>
              <p className="text-xs text-gray-400 mb-0.5">HTTP Status</p>
              {entry.async ? (
                <span className="font-mono text-xs bg-purple-100 text-purple-600 px-1.5 py-0.5 rounded">
                  async
                </span>
              ) : entry.responseStatus ? (
                <span
                  className={clsx(
                    'font-mono text-xs px-1.5 py-0.5 rounded font-semibold',
                    entry.success
                      ? 'bg-green-100 text-green-700'
                      : 'bg-red-100 text-red-600'
                  )}
                >
                  {entry.responseStatus}
                </span>
              ) : (
                <span className="text-gray-300 text-xs">—</span>
              )}
            </div>
            <div>
              <p className="text-xs text-gray-400 mb-0.5">Duration</p>
              <span className="flex items-center gap-1 text-xs text-gray-700">
                <Clock className="w-3 h-3 text-gray-400" />
                {entry.durationMs != null ? `${entry.durationMs}ms` : '—'}
              </span>
            </div>
            <div>
              <p className="text-xs text-gray-400 mb-0.5">Trigger Source</p>
              {entry.triggerSource === 'manual' ? (
                <span className="flex items-center gap-1 text-xs text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded-full border border-emerald-200 w-fit">
                  <Play className="w-3 h-3" /> Manual
                </span>
              ) : (
                <span className="flex items-center gap-1 text-xs text-gray-500">
                  <CalendarClock className="w-3 h-3" /> Scheduled
                </span>
              )}
            </div>
            <div>
              <p className="text-xs text-gray-400 mb-0.5">Full Run ID</p>
              <div className="flex items-center gap-1">
                <span className="font-mono text-xs text-gray-600 truncate">
                  {entry.id}
                </span>
                <CopyButton text={entry.id} />
              </div>
            </div>
          </div>

          {/* Payload */}
          {entry.payload ? (
            <CodeBlock label="Request Payload (resolved)" content={entry.payload} />
          ) : (
            <div>
              <p className="text-xs font-medium text-gray-500 uppercase tracking-wide mb-1">
                Request Payload
              </p>
              <p className="text-xs text-gray-400 italic">No payload</p>
            </div>
          )}

          {/* Response */}
          {entry.responseBody ? (
            <CodeBlock label="Response Body" content={entry.responseBody} />
          ) : null}

          {/* Async callback data */}
          {entry.asyncStatus && (
            <div className="border border-amber-200 rounded-lg p-3 bg-amber-50/50 text-xs space-y-1">
              <p className="font-medium text-amber-700 uppercase tracking-wide text-[10px]">
                Async Job Status
              </p>
              <div className="flex items-center gap-4 text-gray-600">
                <span>
                  Status:{' '}
                  <span
                    className={
                      entry.asyncStatus === 'pending'
                        ? 'text-amber-600 font-medium'
                        : entry.asyncStatus === 'completed'
                        ? 'text-green-700 font-medium'
                        : 'text-red-600 font-medium'
                    }
                  >
                    {entry.asyncStatus}
                  </span>
                </span>
                {entry.callbackReceivedAt && (
                  <span className="text-gray-400">
                    Callback received:{' '}
                    {format(new Date(entry.callbackReceivedAt), 'MMM d, yyyy — HH:mm:ss')}
                  </span>
                )}
              </div>
              {entry.asyncStatus === 'pending' && (
                <p className="text-amber-500 italic">
                  Waiting for the process to POST to the callback URL…
                </p>
              )}
            </div>
          )}

          {/* Callback data from the process */}
          {entry.callbackData && (
            <CodeBlock
              label="Callback Data (from process)"
              content={JSON.stringify(entry.callbackData)}
            />
          )}

          {/* Error */}
          {entry.errorMessage && (
            <div>
              <p className="text-xs font-medium text-red-500 uppercase tracking-wide mb-1">
                Error
              </p>
              <pre className="text-xs bg-red-50 border border-red-200 rounded-md p-3 text-red-600 whitespace-pre-wrap break-words font-mono">
                {entry.errorMessage}
              </pre>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-3 border-t border-gray-200 shrink-0 flex justify-end">
          <button
            onClick={onClose}
            className="px-4 py-2 text-sm text-gray-600 border border-gray-300 rounded-md hover:bg-gray-50 transition-colors"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
