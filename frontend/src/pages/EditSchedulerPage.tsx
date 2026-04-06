import { useParams, Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { useScheduler, useUpdateScheduler } from '../api/client';
import SchedulerForm from '../components/SchedulerForm';

export default function EditSchedulerPage() {
  const { id } = useParams<{ id: string }>();
  const { data: scheduler, isLoading } = useScheduler(id!);
  const update = useUpdateScheduler(id!);

  if (isLoading) {
    return (
      <div className="p-6 text-sm text-gray-400">Loading scheduler…</div>
    );
  }

  if (!scheduler) {
    return (
      <div className="p-6 text-sm text-red-500">Scheduler not found.</div>
    );
  }

  return (
    <div className="p-6 max-w-3xl mx-auto">
      <Link
        to={`/schedulers/${id}`}
        className="inline-flex items-center gap-1.5 text-sm text-gray-500 hover:text-gray-700 mb-5"
      >
        <ArrowLeft className="w-4 h-4" /> Back to Scheduler
      </Link>

      <div className="bg-white rounded-xl border border-gray-200 p-6">
        <h1 className="text-lg font-semibold text-gray-900 mb-5">
          Edit Scheduler
        </h1>
        <SchedulerForm
          initialData={scheduler}
          onSubmit={async (data) => { await update.mutateAsync(data); }}
          submitLabel="Save Changes"
        />
      </div>
    </div>
  );
}
