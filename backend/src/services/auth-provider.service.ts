/**
 * Auth provider abstraction layer.
 *
 * Currently backed by AWS Cognito. To switch to Okta (or any other IdP):
 *   1. Implement OktaProvider below (or in a separate file)
 *   2. Set AUTH_PROVIDER=okta in your environment
 *   3. Add OKTA_DOMAIN and OKTA_API_TOKEN env vars
 *
 * The rest of the app (handlers, frontend) never changes.
 */

// ─── Shared types ─────────────────────────────────────────────────────────────

export type UserRole = 'admin' | 'developer' | 'viewer';

export interface AppUser {
  /** Unique identifier from the IdP (Cognito sub, Okta userId, etc.) */
  id: string;
  email: string;
  role: UserRole | 'no-role';
  /** Human-readable status: active | pending | disabled */
  status: 'active' | 'pending' | 'disabled';
  createdAt: string;
}

// ─── Interface ────────────────────────────────────────────────────────────────

export interface AuthProviderService {
  /** Return all users with their assigned role. */
  listUsers(): Promise<AppUser[]>;
}

// ─── Cognito implementation ───────────────────────────────────────────────────

import {
  CognitoIdentityProviderClient,
  ListUsersCommand,
  AdminListGroupsForUserCommand,
} from '@aws-sdk/client-cognito-identity-provider';

const KNOWN_ROLES: UserRole[] = ['admin', 'developer', 'viewer'];

class CognitoProvider implements AuthProviderService {
  private readonly client = new CognitoIdentityProviderClient({
    region: process.env.AWS_REGION_NAME ?? process.env.AWS_REGION ?? 'us-east-1',
  });
  private readonly userPoolId = process.env.USER_POOL_ID ?? '';

  async listUsers(): Promise<AppUser[]> {
    const resp = await this.client.send(
      new ListUsersCommand({ UserPoolId: this.userPoolId, Limit: 60 })
    );

    const withRoles = await Promise.all(
      (resp.Users ?? []).map(async (u) => {
        const id       = u.Username ?? '';
        const email    = u.Attributes?.find((a) => a.Name === 'email')?.Value ?? id;
        const cogStatus = u.UserStatus ?? '';
        const enabled  = u.Enabled ?? true;

        const status: AppUser['status'] =
          !enabled                               ? 'disabled' :
          cogStatus === 'FORCE_CHANGE_PASSWORD'  ? 'pending'  :
          cogStatus === 'UNCONFIRMED'            ? 'pending'  : 'active';

        let role: UserRole | 'no-role' = 'no-role';
        try {
          const grpResp = await this.client.send(
            new AdminListGroupsForUserCommand({ UserPoolId: this.userPoolId, Username: id })
          );
          const groups = (grpResp.Groups ?? []).map((g) => g.GroupName ?? '');
          const matched = KNOWN_ROLES.find((r) => groups.includes(r));
          if (matched) role = matched;
        } catch { /* no groups → no-role */ }

        return {
          id,
          email,
          role,
          status,
          createdAt: u.UserCreateDate?.toISOString() ?? new Date().toISOString(),
        };
      })
    );

    const ORDER: Record<string, number> = { admin: 0, developer: 1, viewer: 2, 'no-role': 3 };
    return withRoles.sort((a, b) => (ORDER[a.role] ?? 9) - (ORDER[b.role] ?? 9));
  }
}

// ─── Future: Okta implementation ──────────────────────────────────────────────
//
// class OktaProvider implements AuthProviderService {
//   async listUsers(): Promise<AppUser[]> {
//     const resp = await fetch(
//       `https://${process.env.OKTA_DOMAIN}/api/v1/users?limit=200`,
//       { headers: { Authorization: `SSWS ${process.env.OKTA_API_TOKEN}` } }
//     );
//     const users = await resp.json();
//     // Map Okta user + group membership to AppUser[]
//     ...
//   }
// }

// ─── Factory ──────────────────────────────────────────────────────────────────

export function getAuthProvider(): AuthProviderService {
  const provider = (process.env.AUTH_PROVIDER ?? 'cognito').toLowerCase();
  if (provider === 'cognito') return new CognitoProvider();
  // if (provider === 'okta') return new OktaProvider();
  throw new Error(`Unknown AUTH_PROVIDER: "${provider}". Supported: cognito`);
}
