import { useState } from 'react';
import { Users, Search, RefreshCw, Info } from 'lucide-react';
import { format } from 'date-fns';
import { useUsers } from '../api/client';
import type { AppUser, UserRole } from '../types';

// ─── Role badge ───────────────────────────────────────────────────────────────

const ROLE_STYLES: Record<string, { label: string; cls: string }> = {
  admin:     { label: 'Admin',     cls: 'bg-indigo-50 text-indigo-700 ring-1 ring-indigo-200' },
  developer: { label: 'Developer', cls: 'bg-sky-50 text-sky-700 ring-1 ring-sky-200' },
  viewer:    { label: 'Viewer',    cls: 'bg-gray-100 text-gray-600 ring-1 ring-gray-200' },
  'no-role': { label: 'No role',   cls: 'bg-amber-50 text-amber-600 ring-1 ring-amber-200' },
};

function RoleBadge({ role }: { role: AppUser['role'] }) {
  const { label, cls } = ROLE_STYLES[role] ?? ROLE_STYLES['no-role'];
  return (
    <span className={`inline-block text-xs font-medium px-2.5 py-0.5 rounded-full ${cls}`}>
      {label}
    </span>
  );
}

// ─── Status badge ─────────────────────────────────────────────────────────────

const STATUS_STYLES = {
  active:   'bg-green-50 text-green-700 ring-1 ring-green-200',
  pending:  'bg-amber-50 text-amber-600 ring-1 ring-amber-200',
  disabled: 'bg-red-50 text-red-500 ring-1 ring-red-200',
};

function StatusBadge({ status }: { status: AppUser['status'] }) {
  return (
    <span className={`inline-block text-xs font-medium px-2.5 py-0.5 rounded-full capitalize ${STATUS_STYLES[status]}`}>
      {status}
    </span>
  );
}

// ─── User avatar (initials) ───────────────────────────────────────────────────

function Avatar({ email }: { email: string }) {
  const initials = email.split('@')[0].slice(0, 2).toUpperCase();
  return (
    <div className="w-8 h-8 rounded-full bg-gradient-to-br from-sky-400 to-indigo-500 flex items-center justify-center shrink-0">
      <span className="text-white text-xs font-semibold">{initials}</span>
    </div>
  );
}

// ─── Filter tabs ──────────────────────────────────────────────────────────────

type Filter = 'all' | UserRole | 'no-role';

const FILTERS: { key: Filter; label: string }[] = [
  { key: 'all',       label: 'All' },
  { key: 'admin',     label: 'Admin' },
  { key: 'developer', label: 'Developer' },
  { key: 'viewer',    label: 'Viewer' },
  { key: 'no-role',   label: 'No role' },
];

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function UsersPage() {
  const { data: users = [], isLoading, refetch, isFetching } = useUsers();
  const [filter, setFilter] = useState<Filter>('all');
  const [search, setSearch] = useState('');

  const filtered = users.filter((u) => {
    if (filter !== 'all' && u.role !== filter) return false;
    if (search && !u.email.toLowerCase().includes(search.toLowerCase())) return false;
    return true;
  });

  // Counts per role for filter badges
  const counts: Record<string, number> = { all: users.length };
  for (const u of users) {
    counts[u.role] = (counts[u.role] ?? 0) + 1;
  }

  const provider = import.meta.env.VITE_AUTH_PROVIDER_LABEL ?? 'your identity provider';

  return (
    <div className="p-6 max-w-5xl mx-auto">
      {/* Header */}
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-xl font-semibold text-gray-900">Users</h1>
          <p className="text-sm text-gray-500 mt-1">
            {users.length} user{users.length !== 1 ? 's' : ''} in your organisation
          </p>
        </div>
        <button
          onClick={() => refetch()}
          disabled={isFetching}
          className="flex items-center gap-2 px-3 py-2 text-sm text-gray-600 border border-gray-200 rounded-md hover:bg-gray-50 transition-colors disabled:opacity-50"
        >
          <RefreshCw className={`w-4 h-4 ${isFetching ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {/* Read-only notice */}
      <div className="flex items-start gap-2.5 bg-sky-50 border border-sky-200 rounded-lg px-4 py-3 mb-5 text-sm text-sky-700">
        <Info className="w-4 h-4 shrink-0 mt-0.5" />
        <p>
          User access and roles are managed in <span className="font-medium">{provider}</span>.
          Changes made there are reflected here automatically.
        </p>
      </div>

      {/* Filter tabs + search */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div className="flex gap-1">
          {FILTERS.map(({ key, label }) => (
            <button
              key={key}
              onClick={() => setFilter(key)}
              className={[
                'px-3 py-1.5 text-xs font-medium rounded-md transition-colors',
                filter === key
                  ? 'bg-sky-600 text-white'
                  : 'text-gray-600 hover:bg-gray-100',
              ].join(' ')}
            >
              {label}
              {counts[key] !== undefined && (
                <span className={`ml-1.5 ${filter === key ? 'opacity-75' : 'text-gray-400'}`}>
                  {counts[key]}
                </span>
              )}
            </button>
          ))}
        </div>

        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-400" />
          <input
            type="text"
            placeholder="Search by email…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-8 pr-3 py-1.5 text-sm border border-gray-200 rounded-md focus:outline-none focus:ring-2 focus:ring-sky-500 w-52"
          />
        </div>
      </div>

      {/* Table */}
      <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
        {isLoading ? (
          <div className="flex items-center justify-center h-40 text-gray-400 text-sm">
            Loading users…
          </div>
        ) : filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-40 gap-2 text-gray-400">
            <Users className="w-8 h-8 opacity-30" />
            <p className="text-sm">No users match this filter.</p>
          </div>
        ) : (
          <table className="w-full text-sm">
            <thead className="bg-gray-50 border-b border-gray-200">
              <tr>
                <th className="text-left px-4 py-3 font-medium text-gray-500">User</th>
                <th className="text-left px-4 py-3 font-medium text-gray-500">Role</th>
                <th className="text-left px-4 py-3 font-medium text-gray-500">Status</th>
                <th className="text-left px-4 py-3 font-medium text-gray-500">Joined</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {filtered.map((user) => (
                <tr key={user.id} className="hover:bg-gray-50 transition-colors">
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-3">
                      <Avatar email={user.email} />
                      <span className="font-medium text-gray-900">{user.email}</span>
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <RoleBadge role={user.role} />
                  </td>
                  <td className="px-4 py-3">
                    <StatusBadge status={user.status} />
                  </td>
                  <td className="px-4 py-3 text-gray-500 text-xs whitespace-nowrap">
                    {format(new Date(user.createdAt), 'MMM d, yyyy')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Role legend */}
      <div className="mt-5 grid grid-cols-1 sm:grid-cols-3 gap-3">
        {[
          { role: 'admin',     desc: 'Full access — create, edit, delete and toggle schedulers.' },
          { role: 'developer', desc: 'Can create, edit and toggle schedulers. Cannot delete.' },
          { role: 'viewer',    desc: 'Read-only access to schedulers, history and audit log.' },
        ].map(({ role, desc }) => (
          <div key={role} className="bg-gray-50 rounded-lg border border-gray-200 px-4 py-3 flex gap-3">
            <RoleBadge role={role as UserRole} />
            <p className="text-xs text-gray-500 leading-relaxed">{desc}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
