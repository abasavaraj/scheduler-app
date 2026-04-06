import { ArrowLeft } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useCreateScheduler } from '../api/client';
import SchedulerForm from '../components/SchedulerForm';

export default function CreateSchedulerPage() {
  const create = useCreateScheduler();

  return (
    <div className="p-6 max-w-3xl mx-auto">
      <Link
        to="/schedulers"
        className="inline-flex items-center gap-1.5 text-sm text-gray-500 hover:text-gray-700 mb-5"
      >
        <ArrowLeft className="w-4 h-4" /> Back to Schedulers
      </Link>

      <div className="bg-white rounded-xl border border-gray-200 p-6">
        <h1 className="text-lg font-semibold text-gray-900 mb-5">
          Create Scheduler
        </h1>
        <SchedulerForm
          onSubmit={async (data) => { await create.mutateAsync(data); }}
          submitLabel="Create Scheduler"
        />
      </div>
    </div>
  );
}
