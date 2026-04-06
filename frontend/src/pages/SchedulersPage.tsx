import { Link } from 'react-router-dom';
import { Plus } from 'lucide-react';
import toast from 'react-hot-toast';
import {
  useSchedulers,
  useToggleScheduler,
  useDeleteScheduler,
} from '../api/client';
import SchedulerTable from '../components/SchedulerTable';
import { usePermissions } from '../auth/usePermissions';

export default function SchedulersPage() {
  const { data: schedulers = [], isLoading } = useSchedulers();
  const toggle = useToggleScheduler();
  const remove = useDeleteScheduler();
  const { canWrite } = usePermissions();

  function handleToggle(id: string) {
    toggle.mutate(id, {
      onSuccess: (updated) => {
        toast.success(
          `Scheduler ${updated.status === 'active' ? 'enabled' : 'disabled'}`
        );
      },
      onError: () => toast.error('Failed to toggle scheduler'),
    });
  }

  function handleDelete(id: string) {
    if (!window.confirm('Delete this scheduler? This cannot be undone.')) return;
    remove.mutate(id, {
      onSuccess: () => toast.success('Scheduler deleted'),
      onError: () => toast.error('Failed to delete scheduler'),
    });
  }

  return (
    <div className="p-6 max-w-6xl mx-auto">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-xl font-semibold text-gray-900">Schedulers</h1>
          <p className="text-sm text-gray-500 mt-1">
            {schedulers.length} scheduler{schedulers.length !== 1 ? 's' : ''} configured
          </p>
        </div>
        {canWrite && (
          <Link
            to="/schedulers/new"
            className="flex items-center gap-2 px-4 py-2 bg-sky-600 text-white text-sm font-medium rounded-md hover:bg-sky-700 transition-colors"
          >
            <Plus className="w-4 h-4" />
            New Scheduler
          </Link>
        )}
      </div>

      <SchedulerTable
        schedulers={schedulers}
        onToggle={handleToggle}
        onDelete={handleDelete}
        loading={isLoading}
      />
    </div>
  );
}
