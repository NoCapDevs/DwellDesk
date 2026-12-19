import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import {
  formatINR,
  layoutTotals,
  planFromRooms,
  roomSizes,
  sharingLabel,
  type Paise,
} from '@dwelldesk/core';
import { Card } from '@dwelldesk/ui';
import { requireOwner } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { DEPOSITS, SETUP_STEPS, SETUP_TITLES, daysLabel, lateFeeLabel, ordinal } from './options';
import { SetupShell, StepHeader } from './SetupShell';
import {
  DetailsStep,
  GoLiveButton,
  RoomsStep,
  RulesStep,
  WardensStep,
  type PendingWarden,
} from './steps';

export const metadata: Metadata = { title: 'Set up your PG' };

const DEFAULT_FLOORS = [
  { rooms: 4, beds: 2 },
  { rooms: 4, beds: 2 },
];

/** Registering a PG in five steps (roadmap 1.3). Spec: docs/specs/2026-12-19-setup-wizard. */
export default async function SetupPage({
  searchParams,
}: {
  searchParams: Promise<{ step?: string; new?: string }>;
}) {
  const ctx = await requireOwner();
  const sp = await searchParams;
  const creating = sp.new === '1' || !ctx.current;
  const pg = creating ? null : ctx.current;
  if (pg?.live) redirect('/owner');
  const canCancel = ctx.properties.some((p) => p.live);
  const reached = pg?.setupStep ?? 1;
  const step = Math.min(Math.max(Number(sp.step) || reached, 1), reached);
  const label = canCancel ? 'Adding a PG' : `Registering ${pg?.name ?? 'your PG'}`;

  const supabase = await createClient();
  const settings = pg
    ? (
        await supabase
          .from('property_settings')
          .select('*')
          .eq('property_id', pg.id)
          .single()
          .throwOnError()
      ).data
    : null;

  let body: React.ReactNode;
  if (step === 1 || !pg || !settings) {
    const { data: extra } = pg
      ? await supabase.from('properties').select('pg_type').eq('id', pg.id).single()
      : { data: null };
    body = (
      <DetailsStep
        initial={{
          propertyId: pg?.id ?? null,
          name: pg?.name ?? '',
          place: pg ? [pg.area, pg.city].filter(Boolean).join(', ') : '',
          pgType: extra?.pg_type ?? null,
          upiId: settings?.upi_id ?? '',
        }}
      />
    );
  } else if (step === 2) {
    body = (
      <RulesStep
        propertyId={pg.id}
        initial={{
          dueDay: settings.due_day,
          depositMonths: settings.deposit_months,
          noticeDays: settings.notice_days,
          lockInMonths: settings.lock_in_months,
          lateFee: {
            kind: settings.late_fee_kind,
            amount: settings.late_fee_amount,
            graceDays: settings.late_fee_grace_days,
          },
        }}
      />
    );
  } else if (step === 3 || step === 5) {
    const [layout, rents] = await Promise.all([loadLayout(pg.id), loadRents(pg.id)]);
    if (step === 3) {
      body = (
        <RoomsStep
          propertyId={pg.id}
          initialFloors={layout.length ? layout : DEFAULT_FLOORS}
          initialRents={Object.fromEntries(Object.entries(rents).map(([k, v]) => [k, v / 100]))}
        />
      );
    } else {
      const totals = layoutTotals(layout);
      const wardens = await loadWardens(pg.id);
      const { data: extra } = await supabase
        .from('properties')
        .select('self_managed')
        .eq('id', pg.id)
        .single();
      const deposit = DEPOSITS.find((d) => d.value === settings.deposit_months)?.label ?? '';
      const rows: [string, string][] = [
        ['PG', [pg.name, [pg.area, pg.city].filter(Boolean).join(', ')].join(' · ')],
        ['Rooms', `${totals.rooms} rooms · ${totals.beds} beds`],
        [
          'Rent',
          roomSizes(layout)
            .map((n) => `${sharingLabel(n)} ${rents[n] ? formatINR(rents[n] as Paise) : '—'}`)
            .join(' · '),
        ],
        [
          'Rules',
          [
            `Due by ${ordinal(settings.due_day)}`,
            settings.deposit_months ? `${deposit} deposit` : 'No deposit',
            `${daysLabel(settings.notice_days)} notice`,
            settings.late_fee_kind === 'none'
              ? 'no late fee'
              : `late fee ${lateFeeLabel({ kind: settings.late_fee_kind, amount: settings.late_fee_amount, graceDays: settings.late_fee_grace_days })}`,
          ].join(' · '),
        ],
        [
          'Wardens',
          extra?.self_managed
            ? 'You manage it yourself'
            : wardens.length
              ? wardens.map((w) => w.name).join(', ')
              : 'None yet',
        ],
      ];
      body = (
        <div className="space-y-4">
          <Card className="p-0">
            <dl>
              {rows.map(([k, v]) => (
                <div key={k} className="flex gap-3 border-b border-line p-3 last:border-0">
                  <dt className="w-20 shrink-0 text-base text-ink-muted">{k}</dt>
                  <dd className="min-w-0 flex-1 text-base font-semibold">{v}</dd>
                </div>
              ))}
            </dl>
          </Card>
          <Card className="space-y-3">
            <h2 className="text-lg font-bold">What happens next</h2>
            <ol className="space-y-3">
              {[
                [
                  'You share one link',
                  'Post it in your PG’s WhatsApp group, or stick the poster at the desk.',
                ],
                [
                  'Residents fill in their own details',
                  'Name, room, family contact and ID. About 2 minutes each.',
                ],
                [
                  'You add rent and deposit, then lock',
                  'Tick each person against your register. No Excel, no old history.',
                ],
              ].map(([t, d], i) => (
                <li key={t} className="flex items-start gap-3">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary-tint font-display font-bold text-primary">
                    {i + 1}
                  </span>
                  <span>
                    <b className="block text-base">{t}</b>
                    <span className="block text-sm text-ink-muted">{d}</span>
                  </span>
                </li>
              ))}
            </ol>
          </Card>
          <GoLiveButton propertyId={pg.id} />
        </div>
      );
    }
  } else {
    const [{ data: extra }, wardens] = await Promise.all([
      supabase.from('properties').select('self_managed').eq('id', pg.id).single(),
      loadWardens(pg.id),
    ]);
    body = (
      <WardensStep
        propertyId={pg.id}
        selfManaged={extra?.self_managed ?? false}
        wardens={wardens}
      />
    );
  }

  return (
    <SetupShell label={label} canCancel={canCancel}>
      <div className="space-y-6">
        <StepHeader
          pgName={pg?.name ?? ''}
          step={step}
          steps={SETUP_STEPS}
          title={SETUP_TITLES[step - 1]!}
        />
        {body}
      </div>
    </SetupShell>
  );

  async function loadLayout(propertyId: string) {
    const { data } = await supabase
      .from('floors')
      .select('sort, rooms(id, beds(id))')
      .eq('property_id', propertyId)
      .order('sort')
      .throwOnError();
    return planFromRooms(data.map((f) => f.rooms.map((r) => r.beds.length)));
  }

  async function loadRents(propertyId: string): Promise<Record<number, number>> {
    const { data } = await supabase
      .from('standard_rents')
      .select('beds_per_room, rent')
      .eq('property_id', propertyId)
      .throwOnError();
    return Object.fromEntries(data.map((r) => [r.beds_per_room, r.rent]));
  }

  async function loadWardens(propertyId: string): Promise<PendingWarden[]> {
    const [{ data: invites }, { data: staff }] = await Promise.all([
      supabase
        .from('staff_invites')
        .select('id, full_name, email')
        .eq('status', 'pending')
        .contains('property_ids', [propertyId])
        .order('created_at')
        .throwOnError(),
      supabase
        .from('staff_list')
        .select('full_name, email, property_ids')
        .eq('role', 'warden')
        .contains('property_ids', [propertyId])
        .throwOnError(),
    ]);
    return [
      ...staff.map((s) => ({
        inviteId: null,
        name: s.full_name ?? s.email ?? '',
        email: s.email ?? '',
      })),
      ...invites.map((i) => ({
        inviteId: i.id,
        name: i.full_name ?? i.email ?? '',
        email: i.email ?? '',
      })),
    ];
  }
}
