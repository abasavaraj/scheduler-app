import { useState } from 'react';
import { format } from 'date-fns';
import { CheckCircle, XCircle, Clock, Zap, Hourglass, Timer, Play, CalendarClock } from 'lucide-react';
import { clsx } from 'clsx';
import type { HistoryEntry } from '../types';
import HistoryDetailModal from './HistoryDetailModal';

interface Props {
  entries: HistoryEntry[];
  showSchedulerName?: boolean;
  loading?: boolean;
}

export default function HistoryTable({
  entries,
  showSchedulerName,
  loading,
}: Props) {
  const [selected, setSelected] = useState<HistoryEntry | null>(null);

  if (loading) {
    return (
      <div className="flex items-center justify-center h-32 text-gray-400 text-sm">
        Loading history…
      </div>
    );
  }

  if (!entries.length) {
    return (
      <div className="flex flex-col items-center justify-center h-32 gap-1 text-gray-400">
        <span className="text-2xl">🕐</span>
        <p className="text-sm">No executions yet.</p>
      </div>
    );
  }

  return (
    <>
      <div className="overflow-x-auto rounded-lg border border-gray-200">
        <table className="w-full text-sm">
          <thead className="bg-gray-50 border-b border-gray-200">
            <tr>
              <th className="text-left px-4 py-3 font-medium text-gray-500">
                Run ID
              </th>
              {showSchedulerName && (
                <th className="text-left px-4 py-3 font-medium text-gray-500">
                  Scheduler
                </th>
              )}
              <th className="text-left px-4 py-3 font-medium text-gray-500">
                Triggered At
              </th>
              <th className="text-left px-4 py-3 font-medium text-gray-500">
                Result
              </th>
              <th className="text-left px-4 py-3 font-medium text-gray-500">
                HTTP Status
              </th>
              <th className="text-left px-4 py-3 font-medium text-gray-500">
                Duration
              </th>
              <th className="text-left px-4 py-3 font-medium text-gray-500">
                Source
              </th>
              <th className="text-left px-4 py-3 font-medium text-gray-500">
                Payload Preview
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100 bg-white">
            {entries.map((e) => {
              const runId = e.id.slice(0, 8).toUpperCase();
              return (
                <tr
                  key={e.id}
                  className={clsx(
                    'hover:bg-gray-50 transition-colors',
                    e.asyncStatus === 'pending' && 'bg-amber-50/40',
                    e.asyncStatus === 'timed_out' && 'bg-orange-50/40',
                    !e.success && e.asyncStatus !== 'pending' && e.asyncStatus !== 'timed_out' && 'bg-red-50/40'
                  )}
                >
                  {/* Clickable Run ID */}
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-1">
                      <button
                        onClick={() => setSelected(e)}
                        className="font-mono text-xs bg-gray-100 hover:bg-sky-100 text-gray-600 hover:text-sky-700 px-1.5 py-0.5 rounded border border-gray-200 hover:border-sky-300 transition-colors cursor-pointer"
                        title="Click to view full execution details"
                      >
                        {runId}
                      </button>
                      {e.async && (
                        <span title="Async execution" className="text-purple-400">
                          <Zap className="w-3 h-3" />
                        </span>
                      )}
                    </div>
                  </td>

                  {showSchedulerName && (
                    <td className="px-4 py-3 text-gray-700 font-medium text-xs">
                      {e.schedulerName ?? e.schedulerId.slice(0, 8) + '…'}
                    </td>
                  )}

                  <td className="px-4 py-3 whitespace-nowrap text-xs text-gray-600">
                    {format(new Date(e.triggeredAt), 'MMM d, HH:mm:ss')}
                  </td>

                  <td className="px-4 py-3">
                    {e.asyncStatus === 'pending' ? (
                      <span className="flex items-center gap-1 text-amber-500 text-xs font-medium">
                        <Hourglass className="w-3.5 h-3.5" /> Pending
                      </span>
                    ) : e.asyncStatus === 'timed_out' ? (
                      <span className="flex items-center gap-1 text-orange-500 text-xs font-medium">
                        <Timer className="w-3.5 h-3.5" /> Timed Out
                      </span>
                    ) : e.asyncStatus === 'completed' || e.success ? (
                      <span className="flex items-center gap-1 text-green-600 text-xs font-medium">
                        <CheckCircle className="w-3.5 h-3.5" />
                        {e.asyncStatus === 'completed' ? 'Completed' : 'Success'}
                      </span>
                    ) : (
                      <span className="flex items-center gap-1 text-red-500 text-xs font-medium">
                        <XCircle className="w-3.5 h-3.5" />
                        Failed
                      </span>
                    )}
                  </td>

                  <td className="px-4 py-3 text-xs">
                    {e.async ? (
                      <span className="inline-block px-1.5 py-0.5 rounded font-mono font-medium bg-purple-100 text-purple-600">
                        async
                      </span>
                    ) : e.responseStatus ? (
                      <span
                        className={clsx(
                          'inline-block px-1.5 py-0.5 rounded font-mono font-medium',
                          e.success
                            ? 'bg-green-100 text-green-700'
                            : 'bg-red-100 text-red-600'
                        )}
                      >
                        {e.responseStatus}
                      </span>
                    ) : (
                      <span className="text-gray-300">—</span>
                    )}
                  </td>

                  <td className="px-4 py-3 text-xs text-gray-500">
                    {e.durationMs != null ? (
                      <span className="flex items-center gap-1">
                        <Clock className="w-3 h-3" />
                        {e.durationMs}ms
                      </span>
                    ) : (
                      '—'
                    )}
                  </td>

                  <td className="px-4 py-3">
                    {e.triggerSource === 'manual' ? (
                      <span className="flex items-center gap-1 text-xs text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded-full border border-emerald-200 w-fit" title="Admin manual trigger">
                        <Play className="w-3 h-3" /> Manual
                      </span>
                    ) : (
                      <span className="flex items-center gap-1 text-xs text-gray-500" title="Scheduled (EventBridge cron)">
                        <CalendarClock className="w-3 h-3" /> Scheduled
                      </span>
                    )}
                  </td>

                  {/* Truncated preview — click Run ID for full view */}
                  <td className="px-4 py-3 max-w-[200px]">
                    {e.errorMessage ? (
                      <span
                        className="text-red-500 text-xs truncate block"
                        title="Click Run ID to view details"
                      >
                        {e.errorMessage.slice(0, 60)}
                        {e.errorMessage.length > 60 ? '…' : ''}
                      </span>
                    ) : e.payload ? (
                      <button
                        onClick={() => setSelected(e)}
                        className="text-gray-400 hover:text-sky-600 font-mono text-xs truncate block text-left w-full transition-colors"
                        title="Click to view full payload"
                      >
                        {e.payload.replace(/\s+/g, ' ').slice(0, 60)}
                        {e.payload.length > 60 ? '…' : ''}
                      </button>
                    ) : (
                      <span className="text-gray-300 text-xs">—</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Detail modal */}
      {selected && (
        <HistoryDetailModal
          entry={selected}
          onClose={() => setSelected(null)}
        />
      )}
    </>
  );
}
