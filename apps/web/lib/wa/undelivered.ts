import { z } from 'zod';
import type { Supabase } from '@/lib/supabase/server';

const row = z.object({
  id: z.string(),
  template: z.string(),
  /** The bill, the resident's approval or the complaint. */
  about_id: z.string(),
  params: z.object({
    name: z.string().nullish(),
    room: z.string().nullish(),
  }),
  reason: z.enum(['number', 'phone', 'trying', 'emailed']),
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
  emailed: 'WhatsApp couldn’t deliver it, so we emailed you',
  trying: 'WhatsApp couldn’t deliver it. We keep trying',
} as const;

/** What to show for one alert. No amounts: wardens see this too. */
export function undeliveredAlert(a: UndeliveredRow, role: 'owner' | 'warden'): UndeliveredAlert {
  const who = a.params.name ?? 'a resident';
  const complaint = `/${role}/complaints?open=${a.about_id}`;
  const bill = role === 'owner' ? `/owner/rent/${a.about_id}` : `/warden/cash#b-${a.about_id}`;
  const [title, href] = ((): [string, string] => {
    switch (a.template) {
      case 'payment_to_check':
        return [`Payment from ${who} to check`, bill];
      case 'cash_wrong':
        return [`${who} says the cash amount is wrong`, bill];
      case 'flag_reply':
        return [`Reply about the payment from ${who}`, bill];
      case 'payment_flagged':
        return [`The owner flagged the payment from ${who}`, bill];
      case 'cash_claimed':
        return [`${who} says they paid you cash`, bill];
      case 'new_tenant':
        return [`New resident to approve: ${who}`, '/owner/approvals'];
      case 'complaint_new':
        return [`New complaint from ${who}`, complaint];
      case 'complaint_late':
        return [`Complaint from ${who} open for 48 hours`, complaint];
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
