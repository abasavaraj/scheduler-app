import { useState } from 'react';
import { ChevronDown, ChevronRight, CheckCircle, XCircle } from 'lucide-react';
import { format } from 'date-fns';
import type { HistoryEntry } from '../types';
import HistoryTable from './HistoryTable';

interface Group {
  schedulerId: string;
  schedulerName: string;
  entries: HistoryEntry[];
}

function buildGroups(entries: HistoryEntry[]): Group[] {
  const map = new Map<string, Group>();
  for (const e of entries) {
    if (!map.has(e.schedulerId)) {
      map.set(e.schedulerId, {
        schedulerId: e.schedulerId,
        schedulerName: e.schedulerName ?? e.schedulerId.slice(0, 8) + '…',
        entries: [],
      });
    }
    map.get(e.schedulerId)!.entries.push(e);
  }
  // Sort groups by most recent run first
  return Array.from(map.values()).sort(
    (a, b) =>
      new Date(b.entries[0].triggeredAt).getTime() -
      new Date(a.entries[0].triggeredAt).getTime()
  );
}

export default function GroupedHistoryView({
  entries,
}: {
  entries: HistoryEntry[];
}) {
  const groups = buildGroups(entries);

  // Open the first group by default
  const [openIds, setOpenIds] = useState<Set<string>>(
    () => new Set(groups[0] ? [groups[0].schedulerId] : [])
  );

  function toggle(id: string) {
    setOpenIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  if (!groups.length) {
    return (
      <div className="flex flex-col items-center justify-center h-32 gap-1 text-gray-400">
        <span className="text-2xl">🕐</span>
        <p className="text-sm">No executions yet.</p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {groups.map((group) => {
        const isOpen = openIds.has(group.schedulerId);
        const successCount = group.entries.filter((e) => e.success).length;
        const failCount = group.entries.length - successCount;
        const successRate = Math.round(
          (successCount / group.entries.length) * 100
        );
        const lastRun = group.entries[0]?.triggeredAt;

        return (
          <div
            key={group.schedulerId}
            className="border border-gray-200 rounded-lg overflow-hidden"
          >
            {/* ── Group header ───────────────────────────────────────── */}
            <button
              onClick={() => toggle(group.schedulerId)}
              className="w-full flex items-center gap-3 px-4 py-3 bg-gray-50 hover:bg-gray-100 transition-colors text-left"
            >
              {isOpen ? (
                <ChevronDown className="w-4 h-4 text-gray-400 shrink-0" />
              ) : (
                <ChevronRight className="w-4 h-4 text-gray-400 shrink-0" />
              )}

              <span className="font-medium text-sm text-gray-800 flex-1 truncate">
                {group.schedulerName}
              </span>

              <div className="flex items-center gap-3 shrink-0 text-xs">
                {successCount > 0 && (
                  <span className="flex items-center gap-1 text-green-600">
                    <CheckCircle className="w-3.5 h-3.5" />
                    {successCount}
                  </span>
                )}
                {failCount > 0 && (
                  <span className="flex items-center gap-1 text-red-500">
                    <XCircle className="w-3.5 h-3.5" />
                    {failCount}
                  </span>
                )}

                <span className="text-gray-400">
                  {group.entries.length} run
                  {group.entries.length !== 1 ? 's' : ''}
                </span>

                {lastRun && (
                  <span className="text-gray-400 hidden sm:inline">
                    Last: {format(new Date(lastRun), 'MMM d, HH:mm')}
                  </span>
                )}

                <span
                  className={`font-medium px-1.5 py-0.5 rounded ${
                    successRate === 100
                      ? 'bg-green-100 text-green-700'
                      : successRate >= 50
                      ? 'bg-yellow-100 text-yellow-700'
                      : 'bg-red-100 text-red-600'
                  }`}
                >
                  {successRate}%
                </span>
              </div>
            </button>

            {/* ── Expanded entries ───────────────────────────────────── */}
            {isOpen && (
              <div className="border-t border-gray-200">
                <HistoryTable entries={group.entries} />
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
