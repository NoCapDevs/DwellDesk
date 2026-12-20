import type { Metadata } from 'next';
import { WhatsAppScreen } from '@/components/WhatsAppScreen';
import { requireOwner } from '@/lib/session';

export const metadata: Metadata = { title: 'WhatsApp' };

export default async function OwnerWhatsAppPage() {
  return <WhatsAppScreen ctx={await requireOwner()} />;
}
