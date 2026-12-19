import Link from 'next/link';
import { sharing } from '@/lib/enquiries';

/** Rooms opened from an enquiry: which bed is this link for? */
export function EnquiryBanner({
  enquiry,
  back,
}: {
  enquiry: { name: string; beds: number | null };
  back: string;
}) {
  return (
    <div className="flex items-start justify-between gap-3 rounded-card border border-ink bg-primary-tint p-4">
      <p className="text-base">
        Pick an empty bed for <span className="font-semibold">{enquiry.name}</span>
        {enquiry.beds ? ` (wants a ${sharing(enquiry.beds)})` : ''}. Their name and mobile are
        filled in.
      </p>
      <Link href={back} className="shrink-0 text-base font-semibold text-ink-muted">
        Cancel
      </Link>
    </div>
  );
}

export function EnquiriesLink({ href }: { href: string }) {
  return (
    <Link
      href={href}
      className="inline-flex min-h-tap items-center text-base font-semibold text-primary"
    >
      Enquiries and desk QR →
    </Link>
  );
}
