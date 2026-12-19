import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { cache } from 'react';
import type { MembershipRole } from '@dwelldesk/db';
import { createClient } from './supabase/server';

export const PROPERTY_COOKIE = 'dd_property';

export interface PropertySummary {
  id: string;
  name: string;
  city: string;
  area: string | null;
  address: string | null;
  /** False while the owner is still in the five setup steps (roadmap 1.3). */
  live: boolean;
  /** The furthest setup step reached, 1–5. */
  setupStep: number;
}

export interface StaffContext {
  userId: string;
  membershipId: string;
  orgId: string;
  orgName: string;
  /** The person's own name (profiles.full_name). */
  fullName: string;
  role: MembershipRole;
  /** False until a warden has seen the first sign-in welcome (/hello). */
  welcomed: boolean;
  /** Properties this user may see (RLS-scoped: wardens get only assigned ones). */
  properties: PropertySummary[];
  current: PropertySummary | null;
}

/**
 * Who is signed in and in which org. `null` = signed out; `{ membership: null }` = signed in
 * but not part of any PG yet (goes to /welcome). Cached per request.
 */
export const getSession = cache(async () => {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;

  const { data: memberships, error } = await supabase
    .from('memberships')
    .select('id, org_id, role, welcomed_at, organizations(name)')
    .eq('user_id', user.id)
    .eq('status', 'active')
    .order('created_at')
    .limit(1);
  if (error) throw error;

  const m = memberships[0];
  if (!m) return { userId: user.id, email: user.email ?? null, context: null };

  const { data: rows, error: pErr } = await supabase
    .from('properties')
    .select('id, name, city, area, address, live_at, setup_step')
    .eq('org_id', m.org_id)
    // id breaks ties (buildings added together), so the default building never flips.
    .order('created_at')
    .order('id');
  if (pErr) throw pErr;

  const { data: me } = await supabase
    .from('profiles')
    .select('full_name')
    .eq('id', user.id)
    .maybeSingle();

  // Wardens never see a PG that isn't live yet.
  const visible: PropertySummary[] = rows
    .filter((p) => m.role === 'owner' || p.live_at !== null)
    .map(({ live_at, setup_step, ...p }) => ({
      ...p,
      live: live_at !== null,
      setupStep: setup_step,
    }));

  const chosen = (await cookies()).get(PROPERTY_COOKIE)?.value;
  const current = visible.find((p) => p.id === chosen) ?? visible[0] ?? null;

  const context: StaffContext = {
    userId: user.id,
    membershipId: m.id,
    orgId: m.org_id,
    orgName: m.organizations?.name ?? '',
    fullName: me?.full_name ?? '',
    role: m.role,
    welcomed: m.welcomed_at !== null,
    properties: visible,
    current,
  };
  return { userId: user.id, email: user.email ?? null, context };
});

/** Where a signed-in user belongs. */
export function homeFor(role: MembershipRole): string {
  return role === 'owner' ? '/owner' : '/warden';
}

async function requireRole(role: MembershipRole): Promise<StaffContext> {
  const session = await getSession();
  if (!session) redirect('/login');
  if (!session.context) redirect('/welcome');
  // Hide, don't lock: a warden opening an owner URL just lands in their own area.
  if (session.context.role !== role) redirect(homeFor(session.context.role));
  return session.context;
}

export const requireOwner = () => requireRole('owner');
export const requireWarden = () => requireRole('warden');

/** Header line under the PG name: "Sunrise Koramangala · Bengaluru". */
export function headerLocation(ctx: StaffContext): string {
  if (!ctx.current) return 'Add your first PG';
  return placeLine(ctx.current);
}

/** Remember which building a staff member is looking at (not a security boundary: RLS is). */
export async function rememberProperty(propertyId: string): Promise<void> {
  (await cookies()).set(PROPERTY_COOKIE, propertyId, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 60 * 60 * 24 * 365,
  });
}

/** "Sunrise Residency · Wakad, Pune": the PG, then its area and city. */
export function placeLine(p: { name: string; area: string | null; city: string }): string {
  return `${p.name} · ${p.area ? `${p.area}, ` : ''}${p.city}`;
}
