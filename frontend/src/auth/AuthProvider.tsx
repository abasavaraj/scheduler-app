import { createContext, useContext, useState, useEffect, ReactNode } from 'react';
import { Authenticator, useAuthenticator } from '@aws-amplify/ui-react';
import { fetchAuthSession, signOut as amplifySignOut } from 'aws-amplify/auth';
import '@aws-amplify/ui-react/styles.css';
import { setAuthToken } from '../api/client';
import type { UserRole } from '../types';

// ─── Helpers ──────────────────────────────────────────────────────────────────

/** Decode the JWT payload (base64url → JSON) to read Cognito group claims. */
function parseRoleFromToken(token: string | null): UserRole {
  if (!token) return 'viewer';
  try {
    const payload = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    const groups: string[] = Array.isArray(payload['cognito:groups']) ? payload['cognito:groups'] : [];
    if (groups.includes('admin')) return 'admin';
    if (groups.includes('developer')) return 'developer';
    if (groups.includes('viewer')) return 'viewer';
  } catch {
    // malformed token — fall through to default
  }
  return 'viewer'; // safest default — no accidental elevated access
}

// ─── Auth context ─────────────────────────────────────────────────────────────

interface AuthUser {
  email: string;
  sub: string;
}

interface AuthContextValue {
  user: AuthUser | null;
  token: string | null;
  role: UserRole;
  signOut: () => void;
}

const AuthContext = createContext<AuthContextValue>({
  user: null,
  token: null,
  role: 'viewer',
  signOut: () => {},
});

export function useAuth() {
  return useContext(AuthContext);
}

// ─── Inner component (inside Authenticator) ───────────────────────────────────

function AuthenticatedApp({ children }: { children: ReactNode }) {
  const { user: ampUser } = useAuthenticator((ctx) => [ctx.user]);
  const [token, setToken] = useState<string | null>(null);

  useEffect(() => {
    async function loadToken() {
      try {
        const session = await fetchAuthSession();
        const idToken = session.tokens?.idToken?.toString() ?? null;
        setToken(idToken);
        setAuthToken(idToken);
      } catch {
        setToken(null);
        setAuthToken(null);
      }
    }
    if (ampUser) loadToken();
    else setAuthToken(null);
  }, [ampUser]);

  const email =
    (ampUser?.signInDetails?.loginId as string | undefined) ??
    (ampUser as { username?: string })?.username ??
    '';

  const sub = (ampUser as { userId?: string })?.userId ?? '';
  const role = parseRoleFromToken(token);

  function signOut() {
    amplifySignOut().catch(() => {});
  }

  return (
    <AuthContext.Provider value={{ user: { email, sub }, token, role, signOut }}>
      {children}
    </AuthContext.Provider>
  );
}

// ─── Local bypass (no Cognito) ────────────────────────────────────────────────

interface Props {
  children: ReactNode;
  bypass?: boolean;
}

// In local dev, read role from env so you can test different roles without AWS.
// Set VITE_LOCAL_ROLE=viewer or VITE_LOCAL_ROLE=developer in .env.local
const localRole = (import.meta.env.VITE_LOCAL_ROLE as UserRole | undefined) ?? 'admin';
const LOCAL_USER: AuthUser = { email: 'local@dev', sub: 'local' };

function BypassAuth({ children }: { children: ReactNode }) {
  return (
    <AuthContext.Provider value={{ user: LOCAL_USER, token: null, role: localRole, signOut: () => {} }}>
      {children}
    </AuthContext.Provider>
  );
}

// ─── Public wrapper ───────────────────────────────────────────────────────────

export function AuthProvider({ children, bypass }: Props) {
  if (bypass) return <BypassAuth>{children}</BypassAuth>;

  return (
    <Authenticator
      loginMechanisms={['email']}
      variation="modal"
      components={{
        Header() {
          return (
            <div className="flex flex-col items-center pt-6 pb-2">
              <svg viewBox="0 0 36 36" fill="none" className="w-10 h-10 mb-2">
                <defs>
                  <linearGradient id="loginBg" x1="0" y1="0" x2="36" y2="36" gradientUnits="userSpaceOnUse">
                    <stop offset="0%" stopColor="#0ea5e9" />
                    <stop offset="100%" stopColor="#6366f1" />
                  </linearGradient>
                </defs>
                <rect width="36" height="36" rx="9" fill="url(#loginBg)" />
                <rect x="7" y="11" width="22" height="17" rx="2.5" stroke="white" strokeWidth="1.5" fill="none" />
                <path d="M7 16.5h22" stroke="white" strokeWidth="1.5" />
                <path d="M12.5 8.5v5M23.5 8.5v5" stroke="white" strokeWidth="1.5" strokeLinecap="round" />
                <circle cx="12.5" cy="21.5" r="1.5" fill="white" />
                <circle cx="18" cy="21.5" r="1.5" fill="white" />
                <circle cx="23.5" cy="21.5" r="1.5" fill="white" />
                <circle cx="12.5" cy="25.5" r="1.5" fill="white" fillOpacity="0.55" />
                <circle cx="18" cy="25.5" r="1.5" fill="white" fillOpacity="0.55" />
              </svg>
              <p className="font-bold text-gray-900 tracking-wide">BIZSYS</p>
              <p className="text-gray-400 text-xs">Internal Scheduler</p>
            </div>
          );
        },
      }}
    >
      {() => <AuthenticatedApp>{children}</AuthenticatedApp>}
    </Authenticator>
  );
}
