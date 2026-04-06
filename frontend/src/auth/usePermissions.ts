import { useAuth } from './AuthProvider';
import type { UserRole } from '../types';

/**
 * Returns boolean permission flags based on the current user's role.
 *
 * | Action         | admin | developer | viewer |
 * |----------------|-------|-----------|--------|
 * | canWrite       |  ✅   |    ✅     |   ❌   |
 * | canDelete      |  ✅   |    ❌     |   ❌   |
 * | canTrigger     |  ✅   |    ❌     |   ❌   |
 * | canViewAudit   |  ✅   |    ✅     |   ✅   |
 */
export function usePermissions() {
  const { role } = useAuth();
  return permissionsForRole(role);
}

export function permissionsForRole(role: UserRole) {
  return {
    canWrite:     role === 'admin' || role === 'developer',
    canDelete:    role === 'admin',
    canTrigger:   role === 'admin',
    canViewAudit: true, // all roles can view audit log (read-only)
    role,
  };
}
