import { WhatsAppLink } from '@/components/WhatsAppLink';
import type { StaffContext } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { setWaAlerts, setWaWarden, startWaLink, unlinkWa } from '@/lib/wa/link-actions';
import { businessNumber, loadWaLinks } from '@/lib/wa/links';

/** The WhatsApp page, for owners and wardens. */
export async function WhatsAppScreen({ ctx }: { ctx: StaffContext }) {
  const current = ctx.current!;
  const view = await loadWaLinks(await createClient(), current.id);
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold">WhatsApp</h1>
        <p className="text-base text-ink-muted">
          No ID photos or residents’ phone numbers are sent on WhatsApp.
        </p>
        <p className="text-base text-ink-muted">
          If we don’t understand a message, the DwellDesk team may read it, with phone numbers
          hidden, to add the words you use.
        </p>
      </div>
      <WhatsAppLink
        view={view}
        pgId={current.id}
        pgName={current.name}
        business={businessNumber()}
        start={startWaLink}
        unlink={unlinkWa}
        choose={setWaWarden}
        alerts={setWaAlerts}
      />
    </div>
  );
}
