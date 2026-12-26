'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Card, SecondaryButton } from '@dwelldesk/ui';
import { LATER_COOKIE, LATER_SECONDS } from '@/lib/wa/later';

/** Home page: asks an owner, or the warden they chose, to connect their phone. */
export function ConnectWhatsAppCard({ href, pgName }: { href: string; pgName: string }) {
  const [hidden, setHidden] = useState(false);
  if (hidden) return null;
  const later = () => {
    document.cookie = `${LATER_COOKIE}=1; path=/; max-age=${LATER_SECONDS}; samesite=lax`;
    setHidden(true);
  };
  return (
    <section aria-labelledby="connect-wa-h">
      <Card className="space-y-3">
        <div>
          <h2 id="connect-wa-h" className="text-lg font-bold text-ink">
            Connect your WhatsApp
          </h2>
          <p className="text-base text-ink-muted">
            Get a message when something at {pgName} needs you. It takes under a minute.
          </p>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <SecondaryButton type="button" onClick={later}>
            Not now
          </SecondaryButton>
          <Link
            href={href}
            className="flex min-h-12 items-center justify-center rounded-md bg-primary px-4 text-base font-semibold text-white hover:bg-primary-hover"
          >
            Connect
          </Link>
        </div>
      </Card>
    </section>
  );
}
