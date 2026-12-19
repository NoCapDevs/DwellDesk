import type { Metadata } from 'next';
import { requireOwner } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { StaffScreen } from './StaffScreen';

export const metadata: Metadata = { title: 'Staff' };

export default async function StaffPage() {
  const ctx = await requireOwner();
  const supabase = await createClient();

  const [{ data: staff, error: sErr }, { data: invites, error: iErr }] = await Promise.all([
    supabase
      .from('staff_list')
      .select('membership_id, role, full_name, phone, email, property_ids')
      .eq('org_id', ctx.orgId)
      .eq('role', 'warden')
      .order('created_at'),
    supabase
      .from('staff_invites')
      .select('id, full_name, phone, email, property_ids')
      .eq('org_id', ctx.orgId)
      .eq('status', 'pending')
      .gt('expires_at', new Date().toISOString())
      .order('created_at'),
  ]);
  if (sErr) throw sErr;
  if (iErr) throw iErr;

  return (
    <StaffScreen
      buildings={ctx.properties.map((p) => ({ id: p.id, name: p.name }))}
      wardens={staff.map((s) => ({
        membershipId: s.membership_id!,
        name: s.full_name,
        phone: s.phone,
        email: s.email,
        propertyIds: s.property_ids ?? [],
      }))}
      invites={invites.map((i) => ({
        id: i.id,
        name: i.full_name,
        phone: i.phone,
        email: i.email,
        propertyIds: i.property_ids,
      }))}
    />
  );
}
