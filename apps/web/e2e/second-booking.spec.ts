import { expect, test } from '@playwright/test';
import { localSql, newPhone, noHorizontalScroll } from './helpers';

// Two people booked the same bed, one after the other. Spec: docs/specs/2026-12-27-small-repairs/spec.md

const pg = '44444444-4444-7444-8444-444444444441';

/** Books the last empty bed of the PG, with ₹5,000 to pay, cash waiting for the owner and a complaint. */
const book = (name: string, phone: string, from: number, to: string) => `
  create temp table b as
    select s.org_id, s.bed_id, public.uuid_v7() as tenant, public.uuid_v7() as stay, public.uuid_v7() as bill,
           public.today_ist() + ${from} as day, ${to} as last,
           (select m.user_id from public.memberships m where m.org_id = s.org_id and m.role = 'owner' limit 1) as owner
    from public.beds x join public.rooms r on r.id = x.room_id join public.bed_status s on s.bed_id = x.id
    where s.property_id = '${pg}' and s.status in ('vacant', 'reserved')
    order by r.name desc, x.label desc limit 1;
  insert into public.tenants (id, org_id, full_name, phone, created_by) select tenant, org_id, '${name}', '${phone}', owner from b;
  insert into public.tenancies (id, org_id, property_id, tenant_id, join_date, move_out_date, created_by)
    select stay, org_id, '${pg}', tenant, day, last, owner from b;
  insert into public.bed_assignments (org_id, property_id, bed_id, tenancy_id, from_date, to_date)
    select org_id, '${pg}', bed_id, stay, day, last from b;
  insert into public.invoices (id, org_id, property_id, tenancy_id, kind, due_date, created_by)
    select bill, org_id, '${pg}', stay, 'deposit', day, owner from b;
  insert into public.invoice_lines (org_id, invoice_id, tenancy_id, kind, description, amount, created_by)
    select org_id, bill, stay, 'deposit', 'Deposit', 500000, owner from b;
  insert into public.payments (org_id, property_id, tenancy_id, amount, method, paid_on, status, recorded_by, recorded_role)
    select org_id, '${pg}', stay, 100000, 'upi', public.today_ist(), 'pending', owner, 'owner' from b;
  insert into public.complaints (org_id, property_id, tenancy_id, category, note, raised_by_role)
    select org_id, '${pg}', stay, 'furniture', 'No mattress for ${name}', 'tenant' from b;
  drop table b;`;

const remove = `
  set session_replication_role = replica;
  create temp table gone as select t.id, t.tenant_id from public.tenancies t join public.tenants n on n.id = t.tenant_id
    where n.phone in ('+917199999981', '+917199999982');
  delete from public.complaints where tenancy_id in (select id from gone);
  delete from public.payments where tenancy_id in (select id from gone);
  delete from public.invoice_lines where tenancy_id in (select id from gone);
  delete from public.invoices where tenancy_id in (select id from gone);
  delete from public.bed_assignments where tenancy_id in (select id from gone);
  delete from public.tenancies where id in (select id from gone);
  delete from public.tenants where id in (select tenant_id from gone);`;

test('two people booked the same bed: both have a room and a joining day', async ({ browser }) => {
  localSql(remove);
  try {
    localSql(
      book('First Booker', '+917199999981', 10, 'public.today_ist() + 40') +
        book('Second Booker', '+917199999982', 45, 'null::date'),
    );
    const day = (n: number) => localSql(`select to_char(public.today_ist() + ${n}, 'FMDD Mon')`);
    const bed = localSql(`select r.name || ' · ' || b.label from public.bed_assignments a
      join public.beds b on b.id = a.bed_id join public.rooms r on r.id = b.room_id
      join public.tenancies t on t.id = a.tenancy_id join public.tenants n on n.id = t.tenant_id
      where n.phone in ('+917199999981', '+917199999982') group by 1`);
    const first = `Room ${bed}, joining ${day(10)}`;
    const second = `Room ${bed}, joining ${day(45)}`;

    const owner = await newPhone(browser, 'owner');
    await owner.goto('/owner/rent');
    const owes = owner.getByRole('region', { name: 'Who owes' }).getByRole('listitem');
    await expect(owes.filter({ hasText: 'First Booker' })).toContainText(first);
    await expect(owes.filter({ hasText: 'Second Booker' })).toContainText(second);
    const waiting = owner.getByRole('region', { name: 'Waiting for your OK' });
    await expect(waiting.getByText(second)).toBeVisible();
    await noHorizontalScroll(owner);

    // The warden's lists: rent, one by one, and complaints.
    const warden = await newPhone(browser, 'warden');
    await warden.goto('/warden/rent');
    const main = warden.getByRole('main');
    await expect(main.getByRole('listitem').filter({ hasText: 'Second Booker' })).toContainText(
      `Room ${bed}`,
    );
    await warden.goto('/warden/complaints');
    await expect(main.getByText('No mattress for Second Booker')).toBeVisible();
    await expect(main.getByText(second)).toBeVisible();
    await expect(main.getByText('Former resident')).toHaveCount(0);
  } finally {
    localSql(remove);
  }
});
