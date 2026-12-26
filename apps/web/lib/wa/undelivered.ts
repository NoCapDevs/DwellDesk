import { z } from 'zod';
import { formatDate, localDate } from '@dwelldesk/core';
import { categoryLabel } from '@/lib/complaint-categories';
import type { Supabase } from '@/lib/supabase/server';

const row = z.object({
  id: z.string(),
  template: z.string(),
  about_id: z.string(),
  params: z.object({
    name: z.string().nullish(),
    count: z.number().optional(),
    date: z.iso.date().optional(),
    category: z.string().optional(),
  }),
  reason: z.enum(['number', 'phone', 'trying']),
});
export type UndeliveredRow = z.infer<typeof row>;

export interface UndeliveredAlert {
  id: string;
  title: string;
  reason: string;
  href: string;
}

const REASON = {
  number: 'This number can’t get WhatsApp messages',
  phone: 'Not on your phone yet. It may be off or have no signal',
  trying: 'WhatsApp couldn’t deliver it. We keep trying',
} as const;

/** What to show for one alert. No amounts: wardens see this too. */
export function undeliveredAlert(a: UndeliveredRow, role: 'owner' | 'warden'): UndeliveredAlert {
  const who = a.params.name ?? 'a resident';
  const [title, href] = ((): [string, string] => {
    switch (a.template) {
      case 'dd_payment_waiting':
        return [`Payment from ${who} to check`, '/owner/rent'];
      case 'dd_cash_handover': {
        const n = a.params.count ?? 0;
        return [
          `Cash handover to check: ${n} ${n === 1 ? 'payment' : 'payments'}`,
          '/owner/rent#handovers',
        ];
      }
      case 'dd_rate_waiting':
        return [`Rent to approve for ${who}`, '/owner/approvals'];
      case 'dd_notice_waiting': {
        const on = a.params.date ? ` on ${formatDate(localDate(a.params.date), true)}` : '';
        return [`${who} wants to leave${on}`, `/owner/beds/move-out/${a.about_id}`];
      }
      case 'dd_complaint_new':
        return [
          `New complaint from ${who}: ${categoryLabel(a.params.category ?? 'other')}`,
          `/${role}/complaints`,
        ];
      default:
        return ['Something needs you', `/${role}`];
    }
  })();
  return { id: a.id, title, reason: REASON[a.reason], href };
}

/** This person's alerts that WhatsApp hasn't delivered, for things still waiting. */
export async function loadUndeliveredAlerts(
  supabase: Supabase,
  propertyId: string,
  role: 'owner' | 'warden',
): Promise<UndeliveredAlert[]> {
  const { data, error } = await supabase.rpc('my_undelivered_alerts', {
    p_property_id: propertyId,
  });
  const parsed = z.array(row).safeParse(data);
  if (error || !parsed.success) {
    // The home page still lists everything waiting; don't break it over this card.
    console.error(JSON.stringify({ msg: 'wa.undelivered_failed', code: error?.code ?? 'shape' }));
    return [];
  }
  return parsed.data.map((a) => undeliveredAlert(a, role));
}
