import { NavLink, Outlet } from 'react-router-dom';
import { LayoutDashboard, CalendarClock, History, LogOut, User, Users } from 'lucide-react';
import { Toaster } from 'react-hot-toast';
import { useAuth } from '../auth/AuthProvider';
import type { UserRole } from '../types';

const ROLE_STYLES: Record<UserRole, { label: string; cls: string }> = {
  admin:     { label: 'Admin',     cls: 'bg-indigo-50 text-indigo-700 ring-indigo-200' },
  developer: { label: 'Developer', cls: 'bg-sky-50 text-sky-700 ring-sky-200' },
  viewer:    { label: 'Viewer',    cls: 'bg-gray-100 text-gray-500 ring-gray-200' },
};

function RoleBadge({ role }: { role: UserRole }) {
  const { label, cls } = ROLE_STYLES[role] ?? ROLE_STYLES.viewer;
  return (
    <span className={`inline-block text-[10px] font-semibold px-2 py-0.5 rounded-full ring-1 ${cls}`}>
      {label}
    </span>
  );
}

const nav = [
  { to: '/',           icon: LayoutDashboard, label: 'Dashboard',  end: true,  adminOnly: false },
  { to: '/schedulers', icon: CalendarClock,   label: 'Schedulers', end: false, adminOnly: false },
  { to: '/history',    icon: History,         label: 'History',    end: false, adminOnly: false },
  { to: '/users',      icon: Users,           label: 'Users',      end: false, adminOnly: true  },
];

export default function Layout() {
  const { user, role, signOut } = useAuth();

  return (
    <div className="flex h-screen bg-gray-50 overflow-hidden">
      {/* Sidebar */}
      <aside className="w-56 bg-white border-r border-gray-200 flex flex-col shrink-0">
        {/* Logo */}
        <div className="flex items-center gap-2.5 px-4 py-4 border-b border-gray-200">
          <svg viewBox="0 0 36 36" fill="none" xmlns="http://www.w3.org/2000/svg" className="w-8 h-8 shrink-0">
            <defs>
              <linearGradient id="sidebarBg" x1="0" y1="0" x2="36" y2="36" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#0ea5e9"/>
                <stop offset="100%" stopColor="#6366f1"/>
              </linearGradient>
            </defs>
            <rect width="36" height="36" rx="9" fill="url(#sidebarBg)"/>
            <rect x="7" y="11" width="22" height="17" rx="2.5" stroke="white" strokeWidth="1.5" fill="none"/>
            <path d="M7 16.5h22" stroke="white" strokeWidth="1.5"/>
            <path d="M12.5 8.5v5M23.5 8.5v5" stroke="white" strokeWidth="1.5" strokeLinecap="round"/>
            <circle cx="12.5" cy="21.5" r="1.5" fill="white"/>
            <circle cx="18"   cy="21.5" r="1.5" fill="white"/>
            <circle cx="23.5" cy="21.5" r="1.5" fill="white"/>
            <circle cx="12.5" cy="25.5" r="1.5" fill="white" fillOpacity="0.55"/>
            <circle cx="18"   cy="25.5" r="1.5" fill="white" fillOpacity="0.55"/>
          </svg>
          <div className="leading-tight">
            <p className="font-bold text-gray-900 text-xs tracking-wide">BIZSYS</p>
            <p className="text-gray-500 text-[10px] leading-none">Internal Scheduler</p>
          </div>
        </div>

        {/* Nav links */}
        <nav className="flex-1 px-3 py-4 space-y-0.5">
          {nav
            .filter(({ adminOnly }) => !adminOnly || role === 'admin')
            .map(({ to, icon: Icon, label, end }) => (
              <NavLink
                key={to}
                to={to}
                end={end}
                className={({ isActive }) =>
                  [
                    'flex items-center gap-2.5 px-3 py-2 rounded-md text-sm font-medium transition-colors',
                    isActive
                      ? 'bg-sky-50 text-sky-700'
                      : 'text-gray-600 hover:bg-gray-100 hover:text-gray-900',
                  ].join(' ')
                }
              >
                <Icon className="w-4 h-4 shrink-0" />
                {label}
              </NavLink>
            ))}
        </nav>

        {/* User info + role + sign out */}
        <div className="px-4 py-3 border-t border-gray-200 space-y-2">
          {user && (
            <>
              <div className="flex items-center gap-2">
                <div className="w-6 h-6 rounded-full bg-sky-100 flex items-center justify-center shrink-0">
                  <User className="w-3.5 h-3.5 text-sky-600" />
                </div>
                <span className="text-xs text-gray-600 truncate flex-1" title={user.email}>
                  {user.email}
                </span>
                {user.email !== 'local@dev' && (
                  <button
                    onClick={signOut}
                    title="Sign out"
                    className="p-1 rounded hover:bg-red-50 text-gray-400 hover:text-red-500 transition-colors"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
              <RoleBadge role={role} />
            </>
          )}
          <p className="text-[10px] text-gray-400">Bizsys Internal Scheduler v1.0</p>
        </div>
      </aside>

      {/* Main */}
      <main className="flex-1 overflow-y-auto">
        <Outlet />
      </main>

      <Toaster
        position="top-right"
        toastOptions={{
          duration: 3000,
          style: { fontSize: '0.875rem' },
        }}
      />
    </div>
  );
}
