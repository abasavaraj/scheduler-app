import { clsx } from 'clsx';

interface Props {
  status: 'active' | 'inactive';
  size?: 'sm' | 'md';
}

export default function StatusBadge({ status, size = 'md' }: Props) {
  const isActive = status === 'active';
  return (
    <span
      className={clsx(
        'inline-flex items-center gap-1 rounded-full font-medium',
        size === 'sm' ? 'px-2 py-0.5 text-xs' : 'px-2.5 py-1 text-xs',
        isActive
          ? 'bg-green-100 text-green-700'
          : 'bg-gray-100 text-gray-500'
      )}
    >
      <span
        className={clsx(
          'w-1.5 h-1.5 rounded-full',
          isActive ? 'bg-green-500' : 'bg-gray-400'
        )}
      />
      {isActive ? 'Active' : 'Inactive'}
    </span>
  );
}
