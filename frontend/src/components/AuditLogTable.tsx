import { format } from 'date-fns';
import { PlusCircle, Pencil, Trash2, ToggleRight, User } from 'lucide-react';
import type { AuditLogEntry, AuditChange } from '../types';

// ─── Action badge ─────────────────────────────────────────────────────────────

const ACTION_CONFIG = {
  create: { label: 'Created', icon: PlusCircle, cls: 'bg-green-50 text-green-700' },
  update: { label: 'Updated', icon: Pencil,     cls: 'bg-sky-50 text-sky-700' },
  delete: { label: 'Deleted', icon: Trash2,      cls: 'bg-red-50 text-red-700' },
  toggle: { label: 'Toggled', icon: ToggleRight, cls: 'bg-purple-50 text-purple-700' },
} as const;

function ActionBadge({ action }: { action: AuditLogEntry['action'] }) {
  const cfg = ACTION_CONFIG[action] ?? ACTION_CONFIG.update;
  const Icon = cfg.icon;
  return (
    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium ${cfg.cls}`}>
      <Icon className="w-3 h-3" />
      {cfg.label}
    </span>
  );
}

// ─── Value renderer ───────────────────────────────────────────────────────────

function Val({ value, dim }: { value: unknown; dim?: boolean }) {
  if (value === undefined || value === null) {
    return <span className="text-gray-300 italic">—</span>;
  }
  const str =
    typeof value === 'object' ? JSON.stringify(value) : String(value);
  return (
    <span className={`font-mono text-xs break-all ${dim ? 'text-gray-400' : 'text-gray-700'}`}>
      {str.length > 120 ? str.slice(0, 120) + '…' : str}
    </span>
  );
}

// ─── Change list ──────────────────────────────────────────────────────────────

function ChangeList({ changes, action }: { changes: AuditChange[]; action: AuditLogEntry['action'] }) {
  if (!changes || changes.length === 0) return null;

  // For create/delete, just list field names + value (compact)
  if (action === 'create') {
    const visible = changes.filter((c) => c.newValue !== undefined && c.newValue !== '');
    return (
      <div className="mt-1.5 flex flex-wrap gap-1">
        {visible.map((c) => (
          <span key={c.field} className="text-xs bg-gray-100 text-gray-600 px-1.5 py-0.5 rounded font-mono">
            {c.field}
          </span>
        ))}
      </div>
    );
  }

  if (action === 'delete') {
    return (
      <p className="mt-1 text-xs text-gray-400 italic">
        Scheduler and all its configuration was permanently removed.
      </p>
    );
  }

  // update / toggle — show before → after for each changed field
  return (
    <div className="mt-2 space-y-1.5">
      {changes.map((c) => (
        <div key={c.field} className="flex items-start gap-2 text-xs">
          <span className="font-mono text-gray-500 shrink-0 min-w-[120px]">{c.field}</span>
          <Val value={c.oldValue} dim />
          <span className="text-gray-300 shrink-0">→</span>
          <Val value={c.newValue} />
        </div>
      ))}
    </div>
  );
}

// ─── Main table ───────────────────────────────────────────────────────────────

interface Props {
  entries: AuditLogEntry[];
  loading?: boolean;
}

export default function AuditLogTable({ entries, loading }: Props) {
  if (loading) {
    return <p className="text-sm text-gray-400 py-4">Loading audit log…</p>;
  }

  if (entries.length === 0) {
    return (
      <div className="flex flex-col items-center py-12 text-gray-400">
        <User className="w-8 h-8 mb-2 opacity-30" />
        <p className="text-sm">No audit entries yet.</p>
        <p className="text-xs mt-0.5">Actions appear here when users create, edit, or delete schedulers.</p>
      </div>
    );
  }

  return (
    <div className="divide-y divide-gray-100">
      {entries.map((entry) => (
        <div key={entry.id} className="py-3.5 flex gap-4">
          {/* Timeline dot */}
          <div className="flex flex-col items-center shrink-0 pt-1">
            <div className="w-2 h-2 rounded-full bg-gray-300 ring-2 ring-white" />
            <div className="w-px flex-1 bg-gray-100 mt-1" />
          </div>

          {/* Content */}
          <div className="flex-1 min-w-0 pb-1">
            <div className="flex flex-wrap items-center gap-2">
              <ActionBadge action={entry.action} />
              <span className="text-xs text-gray-500">
                by <span className="font-medium text-gray-700">{entry.user}</span>
              </span>
              <span className="text-xs text-gray-400 ml-auto shrink-0">
                {format(new Date(entry.timestamp), 'MMM d, yyyy HH:mm:ss')}
              </span>
            </div>
            {entry.changes && (
              <ChangeList changes={entry.changes} action={entry.action} />
            )}
          </div>
        </div>
      ))}
    </div>
  );
}
