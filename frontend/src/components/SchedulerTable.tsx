import { Link } from 'react-router-dom';
import { Edit, Trash2, ToggleLeft, ToggleRight, ExternalLink } from 'lucide-react';
import { formatDistanceToNow } from 'date-fns';
import cronstrue from 'cronstrue';
import type { Scheduler } from '../types';
import StatusBadge from './StatusBadge';
import { usePermissions } from '../auth/usePermissions';

interface Props {
  schedulers: Scheduler[];
  onToggle: (id: string) => void;
  onDelete: (id: string) => void;
  loading?: boolean;
}

function safeCronLabel(cron: string): string {
  try {
    // AWS cron format: cron(0 9 * * ? *) — strip outer wrapper
    const inner = cron.replace(/^cron\((.+)\)$/, '$1');
    return cronstrue.toString(inner, { use24HourTimeFormat: true });
  } catch {
    return cron;
  }
}

export default function SchedulerTable({
  schedulers,
  onToggle,
  onDelete,
  loading,
}: Props) {
  const { canWrite, canDelete } = usePermissions();
  if (loading) {
    return (
      <div className="flex items-center justify-center h-40 text-gray-400 text-sm">
        Loading schedulers…
      </div>
    );
  }

  if (!schedulers.length) {
    return (
      <div className="flex flex-col items-center justify-center h-40 gap-2 text-gray-400">
        <span className="text-3xl">📅</span>
        <p className="text-sm">No schedulers yet. Create your first one!</p>
      </div>
    );
  }

  return (
    <div className="overflow-x-auto rounded-lg border border-gray-200">
      <table className="w-full text-sm">
        <thead className="bg-gray-50 border-b border-gray-200">
          <tr>
            <th className="text-left px-4 py-3 font-medium text-gray-500">Name</th>
            <th className="text-left px-4 py-3 font-medium text-gray-500">Schedule</th>
            <th className="text-left px-4 py-3 font-medium text-gray-500">Target URL</th>
            <th className="text-left px-4 py-3 font-medium text-gray-500">Status</th>
            <th className="text-left px-4 py-3 font-medium text-gray-500">Updated</th>
            <th className="text-right px-4 py-3 font-medium text-gray-500">Actions</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-100 bg-white">
          {schedulers.map((s) => (
            <tr key={s.id} className="hover:bg-gray-50 transition-colors">
              <td className="px-4 py-3">
                <Link
                  to={`/schedulers/${s.id}`}
                  className="font-medium text-gray-900 hover:text-sky-600 transition-colors"
                >
                  {s.name}
                </Link>
                {s.description && (
                  <p className="text-xs text-gray-400 mt-0.5 truncate max-w-[200px]">
                    {s.description}
                  </p>
                )}
              </td>
              <td className="px-4 py-3">
                <span
                  className="text-gray-700 font-mono text-xs bg-gray-100 px-1.5 py-0.5 rounded"
                  title={s.cronExpression}
                >
                  {s.cronExpression}
                </span>
                <p className="text-xs text-gray-400 mt-0.5">
                  {safeCronLabel(s.cronExpression)}
                </p>
              </td>
              <td className="px-4 py-3 max-w-[200px]">
                <a
                  href={s.targetUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="text-sky-600 hover:underline flex items-center gap-1 truncate text-xs"
                >
                  {s.targetUrl}
                  <ExternalLink className="w-3 h-3 shrink-0" />
                </a>
                <span className="text-xs text-gray-400 font-mono">{s.httpMethod}</span>
              </td>
              <td className="px-4 py-3">
                <StatusBadge status={s.status} />
              </td>
              <td className="px-4 py-3 text-xs text-gray-400 whitespace-nowrap">
                {formatDistanceToNow(new Date(s.updatedAt), { addSuffix: true })}
              </td>
              <td className="px-4 py-3">
                <div className="flex items-center justify-end gap-1">
                  {canWrite && (
                    <button
                      onClick={() => onToggle(s.id)}
                      title={s.status === 'active' ? 'Disable' : 'Enable'}
                      className="p-1.5 rounded hover:bg-gray-100 text-gray-400 hover:text-gray-700 transition-colors"
                    >
                      {s.status === 'active' ? (
                        <ToggleRight className="w-4 h-4 text-green-500" />
                      ) : (
                        <ToggleLeft className="w-4 h-4" />
                      )}
                    </button>
                  )}
                  {canWrite && (
                    <Link
                      to={`/schedulers/${s.id}/edit`}
                      className="p-1.5 rounded hover:bg-gray-100 text-gray-400 hover:text-sky-600 transition-colors"
                    >
                      <Edit className="w-4 h-4" />
                    </Link>
                  )}
                  {canDelete && (
                    <button
                      onClick={() => onDelete(s.id)}
                      className="p-1.5 rounded hover:bg-red-50 text-gray-400 hover:text-red-500 transition-colors"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                  {!canWrite && !canDelete && (
                    <span className="text-xs text-gray-300 px-2">View only</span>
                  )}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
