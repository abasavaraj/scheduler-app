import { Link } from 'react-router-dom';
import { CalendarCheck, Activity, AlertTriangle, PlayCircle } from 'lucide-react';
import { formatDistanceToNow } from 'date-fns';
import { useSchedulers, useGlobalHistory } from '../api/client';
import HistoryTable from '../components/HistoryTable';
import type { HistoryEntry, Scheduler } from '../types';
import { usePermissions } from '../auth/usePermissions';

function StatCard({
  label,
  value,
  icon: Icon,
  color,
}: {
  label: string;
  value: number | string;
  icon: React.ElementType;
  color: string;
}) {
  return (
    <div className="bg-white rounded-xl border border-gray-200 p-5 flex items-center gap-4">
      <div className={`rounded-lg p-3 ${color}`}>
        <Icon className="w-5 h-5" />
      </div>
      <div>
        <p className="text-2xl font-bold text-gray-900">{value}</p>
        <p className="text-xs text-gray-500 mt-0.5">{label}</p>
      </div>
    </div>
  );
}

function enrichHistory(
  history: HistoryEntry[],
  schedulers: Scheduler[]
): HistoryEntry[] {
  const map = new Map(schedulers.map((s) => [s.id, s.name]));
  return history.map((h) => ({ ...h, schedulerName: map.get(h.schedulerId) }));
}

export default function DashboardPage() {
  const { data: schedulers = [], isLoading: loadingS } = useSchedulers();
  const { data: history = [], isLoading: loadingH } = useGlobalHistory(10);
  const { canWrite } = usePermissions();

  const now = Date.now();
  const yesterday = now - 24 * 60 * 60 * 1000;

  const active = schedulers.filter((s) => s.status === 'active').length;
  const failedLast24h = history.filter(
    (h) => !h.success && new Date(h.triggeredAt).getTime() >= yesterday
  ).length;
  const executionsToday = history.filter((h) => {
    const t = new Date(h.triggeredAt);
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    return t >= todayStart;
  }).length;

  const enriched = enrichHistory(history, schedulers);

  return (
    <div className="p-6 max-w-6xl mx-auto">
      <div className="mb-6">
        <h1 className="text-xl font-semibold text-gray-900">Dashboard</h1>
        <p className="text-sm text-gray-500 mt-1">
          Overview of your scheduled API jobs
        </p>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
        <StatCard
          label="Total Schedulers"
          value={loadingS ? '—' : schedulers.length}
          icon={CalendarCheck}
          color="bg-sky-50 text-sky-600"
        />
        <StatCard
          label="Active"
          value={loadingS ? '—' : active}
          icon={Activity}
          color="bg-green-50 text-green-600"
        />
        <StatCard
          label="Failed (last 24h)"
          value={loadingH ? '—' : failedLast24h}
          icon={AlertTriangle}
          color={failedLast24h > 0 ? 'bg-red-50 text-red-500' : 'bg-gray-50 text-gray-400'}
        />
        <StatCard
          label="Executions Today"
          value={loadingH ? '—' : executionsToday}
          icon={PlayCircle}
          color="bg-purple-50 text-purple-600"
        />
      </div>

      {/* Recent executions */}
      <div className="bg-white rounded-xl border border-gray-200 p-5">
        <div className="flex items-center justify-between mb-4">
          <h2 className="font-medium text-gray-900 text-sm">
            Recent Executions
          </h2>
          <Link
            to="/history"
            className="text-xs text-sky-600 hover:underline"
          >
            View all →
          </Link>
        </div>
        <HistoryTable
          entries={enriched.slice(0, 10)}
          showSchedulerName
          loading={loadingH}
        />
      </div>

      {/* Quick links */}
      {!loadingS && schedulers.length === 0 && (
        <div className="mt-6 bg-sky-50 border border-sky-200 rounded-xl p-6 text-center">
          <p className="text-sm text-sky-700 mb-3">
            {canWrite
              ? 'No schedulers yet. Create your first one to get started.'
              : 'No schedulers have been configured yet.'}
          </p>
          {canWrite && (
            <Link
              to="/schedulers/new"
              className="inline-flex items-center px-4 py-2 bg-sky-600 text-white text-sm rounded-md hover:bg-sky-700 transition-colors"
            >
              Create Scheduler
            </Link>
          )}
        </div>
      )}
    </div>
  );
}
