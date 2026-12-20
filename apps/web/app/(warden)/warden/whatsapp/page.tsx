import type { Metadata } from 'next';
import { WhatsAppScreen } from '@/components/WhatsAppScreen';
import { requireWarden } from '@/lib/session';

export const metadata: Metadata = { title: 'WhatsApp' };

export default async function WardenWhatsAppPage() {
  return <WhatsAppScreen ctx={await requireWarden()} />;
}
