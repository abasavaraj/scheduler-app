import { useState } from 'react';
import { Search, List, Layers } from 'lucide-react';
import { useGlobalHistory, useSchedulers } from '../api/client';
import HistoryTable from '../components/HistoryTable';
import GroupedHistoryView from '../components/GroupedHistoryView';
import type { HistoryEntry, Scheduler } from '../types';

function enrichHistory(
  history: HistoryEntry[],
  schedulers: Scheduler[]
): HistoryEntry[] {
  const map = new Map(schedulers.map((s) => [s.id, s.name]));
  return history.map((h) => ({ ...h, schedulerName: map.get(h.schedulerId) }));
}

type ViewMode = 'flat' | 'grouped';

export default function HistoryPage() {
  const { data: history = [], isLoading: loadingH } = useGlobalHistory(200);
  const { data: schedulers = [] } = useSchedulers();
  const [search, setSearch] = useState('');
  const [filterStatus, setFilterStatus] = useState<'all' | 'success' | 'failed'>('all');
  const [viewMode, setViewMode] = useState<ViewMode>('grouped');

  const enriched = enrichHistory(history, schedulers);

  const filtered = enriched.filter((h) => {
    if (filterStatus === 'success' && !h.success) return false;
    if (filterStatus === 'failed' && h.success) return false;
    if (search) {
      const q = search.toLowerCase();
      return (
        h.schedulerName?.toLowerCase().includes(q) ||
        h.schedulerId.toLowerCase().includes(q) ||
        h.payload?.toLowerCase().includes(q)
      );
    }
    return true;
  });

  return (
    <div className="p-6 max-w-6xl mx-auto">
      <div className="mb-6">
        <h1 className="text-xl font-semibold text-gray-900">Execution History</h1>
        <p className="text-sm text-gray-500 mt-1">
          {filtered.length} record{filtered.length !== 1 ? 's' : ''} shown
        </p>
      </div>

      {/* ── Filters + view toggle ────────────────────────────────────── */}
      <div className="flex items-center gap-3 mb-4 flex-wrap">
        {/* Search */}
        <div className="relative flex-1 min-w-[200px] max-w-sm">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by scheduler name or payload…"
            className="w-full pl-9 pr-3 py-2 text-sm border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-sky-500"
          />
        </div>

        {/* Status filter */}
        <div className="flex rounded-md border border-gray-300 overflow-hidden text-sm">
          {(['all', 'success', 'failed'] as const).map((f) => (
            <button
              key={f}
              onClick={() => setFilterStatus(f)}
              className={`px-3 py-2 capitalize transition-colors ${
                filterStatus === f
                  ? 'bg-sky-600 text-white'
                  : 'bg-white text-gray-600 hover:bg-gray-50'
              }`}
            >
              {f}
            </button>
          ))}
        </div>

        {/* View mode toggle */}
        <div className="flex rounded-md border border-gray-300 overflow-hidden text-sm ml-auto">
          <button
            onClick={() => setViewMode('flat')}
            title="Flat list"
            className={`flex items-center gap-1.5 px-3 py-2 transition-colors ${
              viewMode === 'flat'
                ? 'bg-sky-600 text-white'
                : 'bg-white text-gray-600 hover:bg-gray-50'
            }`}
          >
            <List className="w-3.5 h-3.5" />
            Flat
          </button>
          <button
            onClick={() => setViewMode('grouped')}
            title="Group by scheduler"
            className={`flex items-center gap-1.5 px-3 py-2 transition-colors border-l border-gray-300 ${
              viewMode === 'grouped'
                ? 'bg-sky-600 text-white'
                : 'bg-white text-gray-600 hover:bg-gray-50'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            Grouped
          </button>
        </div>
      </div>

      {/* ── Content ──────────────────────────────────────────────────── */}
      {viewMode === 'grouped' ? (
        <GroupedHistoryView entries={filtered} />
      ) : (
        <HistoryTable entries={filtered} showSchedulerName loading={loadingH} />
      )}
    </div>
  );
}
